package co.misfinanzas.dev;

import android.app.Activity;
import android.hardware.biometrics.BiometricPrompt;
import android.hardware.fingerprint.FingerprintManager;
import android.os.Build;
import android.os.CancellationSignal;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.function.Consumer;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/** Optional native gate. No password or biometric template enters this component. */
final class BiometricAccess {
 private static final String ALIAS="misfinanzas.biometric.v1",PREF="mf_biometric_v1";
 private final Activity activity;
 private boolean prompting;
 BiometricAccess(Activity activity){this.activity=activity;}
 private android.content.SharedPreferences prefs(){return activity.getSharedPreferences(PREF,Activity.MODE_PRIVATE);}
 private KeyStore store() throws Exception {KeyStore s=KeyStore.getInstance("AndroidKeyStore");s.load(null);return s;}
 private static byte[] decode(String s){return Base64.decode(s,Base64.NO_WRAP);}
 private static String encode(byte[] b){return Base64.encodeToString(b,Base64.NO_WRAP);}
 private boolean available(){if(Build.VERSION.SDK_INT<28)return false;FingerprintManager f=activity.getSystemService(FingerprintManager.class);return f!=null&&f.isHardwareDetected()&&f.hasEnrolledFingerprints();}
 private JSONObject result(boolean enabled) throws Exception {return new JSONObject().put("available",available()).put("enabled",enabled);}
 void clear(){prefs().edit().clear().commit();try{store().deleteEntry(ALIAS);}catch(Exception ignored){}}
 private void createKey() throws Exception {
  KeyGenParameterSpec.Builder spec=new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_DECRYPT)
   .setKeySize(2048).setDigests(KeyProperties.DIGEST_SHA256).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_RSA_OAEP)
   .setUserAuthenticationRequired(true).setInvalidatedByBiometricEnrollment(true);
  if(Build.VERSION.SDK_INT>=30)spec.setUserAuthenticationParameters(0,KeyProperties.AUTH_BIOMETRIC_STRONG);else spec.setUserAuthenticationValidityDurationSeconds(-1);
  KeyPairGenerator generator=KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_RSA,"AndroidKeyStore");generator.initialize(spec.build());generator.generateKeyPair();
 }
 private void seal(JSONObject payload) throws Exception {
  if(payload.toString().length()>8192||!payload.has("owner")||!payload.has("refresh")||!payload.has("key")||!payload.has("stamp")||payload.has("password"))throw new SecurityException("Invalid grant");
  byte[] key=new byte[32],iv=new byte[12],plain=payload.toString().getBytes(StandardCharsets.UTF_8);new SecureRandom().nextBytes(key);new SecureRandom().nextBytes(iv);
  try{Cipher rsa=Cipher.getInstance("RSA/ECB/OAEPWithSHA-256AndMGF1Padding");rsa.init(Cipher.ENCRYPT_MODE,java.security.KeyFactory.getInstance("RSA").generatePublic(new java.security.spec.X509EncodedKeySpec(store().getCertificate(ALIAS).getPublicKey().getEncoded())),new javax.crypto.spec.OAEPParameterSpec("SHA-256","MGF1",java.security.spec.MGF1ParameterSpec.SHA1,javax.crypto.spec.PSource.PSpecified.DEFAULT));Cipher aes=Cipher.getInstance("AES/GCM/NoPadding");aes.init(Cipher.ENCRYPT_MODE,new SecretKeySpec(key,"AES"),new GCMParameterSpec(128,iv));aes.updateAAD(ALIAS.getBytes(StandardCharsets.UTF_8));JSONObject encrypted=new JSONObject().put("wrapped",encode(rsa.doFinal(key))).put("iv",encode(iv)).put("cipher",encode(aes.doFinal(plain)));if(!prefs().edit().putString("sealed",encrypted.toString()).commit())throw new IllegalStateException("Not persisted");}finally{Arrays.fill(key,(byte)0);Arrays.fill(plain,(byte)0);}
 }
 private void open(boolean enrolling,Consumer<JSONObject> reply) throws Exception {
  if(!available()||prompting)throw new IllegalStateException("Huella no disponible");
  JSONObject blob=new JSONObject(prefs().getString("sealed","{}"));Cipher rsa=Cipher.getInstance("RSA/ECB/OAEPWithSHA-256AndMGF1Padding");rsa.init(Cipher.DECRYPT_MODE,store().getKey(ALIAS,null),new javax.crypto.spec.OAEPParameterSpec("SHA-256","MGF1",java.security.spec.MGF1ParameterSpec.SHA1,javax.crypto.spec.PSource.PSpecified.DEFAULT));
  prompting=true;BiometricPrompt.Builder builder=new BiometricPrompt.Builder(activity).setTitle(enrolling?"Activar huella en MisFinanzas":"Acceder a MisFinanzas").setSubtitle("La contraseña sigue disponible").setNegativeButton("Usar contraseña",activity.getMainExecutor(),(dialog,which)->{prompting=false;if(enrolling)clear();error(reply,"Operación cancelada; usa tu contraseña");});
  if(Build.VERSION.SDK_INT>=30)builder.setAllowedAuthenticators(android.hardware.biometrics.BiometricManager.Authenticators.BIOMETRIC_STRONG);
  builder.build().authenticate(new BiometricPrompt.CryptoObject(rsa),new CancellationSignal(),activity.getMainExecutor(),new BiometricPrompt.AuthenticationCallback(){
   @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result){prompting=false;byte[] key=null,plain=null;try{key=result.getCryptoObject().getCipher().doFinal(decode(blob.getString("wrapped")));Cipher aes=Cipher.getInstance("AES/GCM/NoPadding");aes.init(Cipher.DECRYPT_MODE,new SecretKeySpec(key,"AES"),new GCMParameterSpec(128,decode(blob.getString("iv"))));aes.updateAAD(ALIAS.getBytes(StandardCharsets.UTF_8));plain=aes.doFinal(decode(blob.getString("cipher")));JSONObject payload=new JSONObject(new String(plain,StandardCharsets.UTF_8));reply.accept(enrolling?result(true):new JSONObject().put("grant",payload));}catch(Exception e){clear();error(reply,"Autentícate de nuevo con tu contraseña");}finally{if(key!=null)Arrays.fill(key,(byte)0);if(plain!=null)Arrays.fill(plain,(byte)0);}}
   @Override public void onAuthenticationError(int code,CharSequence text){prompting=false;if(enrolling)clear();error(reply,"Huella no confirmada; usa tu contraseña");}
  });
 }
 private static void error(Consumer<JSONObject> reply,String message){try{reply.accept(new JSONObject().put("error",message));}catch(Exception ignored){}}
 void handle(JSONObject message,Consumer<JSONObject> reply){activity.runOnUiThread(()->{try{String action=message.getString("action");if("status".equals(action)){boolean enabled=prefs().contains("sealed")&&store().containsAlias(ALIAS);reply.accept(result(enabled));}else if("clear".equals(action)){clear();reply.accept(result(false));}else if("enroll".equals(action)){if(!available())throw new IllegalStateException();clear();createKey();seal(message.getJSONObject("grant"));open(true,reply);}else if("seal".equals(action)){if(!store().containsAlias(ALIAS)||!prefs().contains("sealed"))throw new IllegalStateException();seal(message.getJSONObject("grant"));reply.accept(result(true));}else if("open".equals(action))open(false,reply);else throw new IllegalArgumentException();}catch(Exception e){if(!"status".equals(message.optString("action")))clear();error(reply,"La huella requiere una nueva autenticación con contraseña");}});}
}
