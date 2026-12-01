package co.misfinanzas.dev;

import android.app.*;
import android.app.job.*;
import android.content.*;
import android.security.keystore.*;
import android.util.Base64;
import org.json.*;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import javax.net.ssl.HttpsURLConnection;
import java.security.*;
import java.net.URL;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** Notification-only capability; never stores a password, wallet key or Auth refresh token. */
final class NotificationState {
    private static final String STORE="mf_shared_notices_v1",KEY="mf_notification_capability_v1";
    static final int PERIODIC=27061,IMMEDIATE=27062;
    private static android.content.SharedPreferences prefs(Context c){return c.getSharedPreferences(STORE,Context.MODE_PRIVATE);}
    private static javax.crypto.SecretKey key() throws Exception {
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);
        if(ks.containsAlias(KEY))return (javax.crypto.SecretKey)ks.getKey(KEY,null);
        KeyGenerator generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(KEY,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setRandomizedEncryptionRequired(true).build());return generator.generateKey();
    }
    private static synchronized JSONObject load(Context c) throws Exception {
        String raw=prefs(c).getString("sealed",null);if(raw==null)return new JSONObject();
        JSONObject sealed=new JSONObject(raw);Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,Base64.decode(sealed.getString("iv"),Base64.NO_WRAP)));cipher.updateAAD("MisFinanzas/notification-state/v1".getBytes(StandardCharsets.UTF_8));
        return new JSONObject(new String(cipher.doFinal(Base64.decode(sealed.getString("data"),Base64.NO_WRAP)),StandardCharsets.UTF_8));
    }
    private static synchronized void save(Context c,JSONObject value) throws Exception {
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.ENCRYPT_MODE,key());cipher.updateAAD("MisFinanzas/notification-state/v1".getBytes(StandardCharsets.UTF_8));byte[] encrypted=cipher.doFinal(value.toString().getBytes(StandardCharsets.UTF_8));
        JSONObject sealed=new JSONObject().put("iv",Base64.encodeToString(cipher.getIV(),Base64.NO_WRAP)).put("data",Base64.encodeToString(encrypted,Base64.NO_WRAP));if(!prefs(c).edit().putString("sealed",sealed.toString()).commit())throw new IOException("Private state could not be saved");
    }
    static synchronized JSONObject prepare(Context c,String owner) throws Exception {
        if(!owner.matches("[a-f0-9]{64}"))throw new JSONException("Invalid owner identity");JSONObject s=load(c);
        if(!owner.equals(s.optString("owner"))){clear(c);s=new JSONObject().put("owner",owner).put("device",UUID.randomUUID().toString()).put("nextSeq",1).put("pending",new JSONArray());}
        byte[] secret=new byte[32];new SecureRandom().nextBytes(secret);StringBuilder token=new StringBuilder();for(byte b:secret)token.append(String.format(Locale.ROOT,"%02x",b&255));s.put("token",token.toString()).put("enabled",false);save(c,s);
        return new JSONObject().put("device",s.getString("device")).put("token",token.toString());
    }
    static synchronized void activate(Context c,JSONObject request) throws Exception {
        JSONObject s=load(c);String key=request.getString("publicKey");if(!(key.startsWith("sb_publishable_")||key.startsWith("eyJ"))||key.length()>2048)throw new JSONException("Invalid public configuration");
        long serverSeq=request.getLong("lastSeq"),seq=serverSeq+1;JSONArray pending=s.optJSONArray("pending");if(pending==null)pending=new JSONArray();
        for(int i=0;i<pending.length();i++)pending.getJSONObject(i).put("seq",seq++);
        s.put("nextSeq",seq).put("publicKey",key).put("enabled",true).put("pending",pending).put("revision",-1);save(c,s);schedule(c,true);
    }
    static synchronized JSONObject status(Context c){try{JSONObject s=load(c);return new JSONObject().put("device",s.optString("device")).put("enabled",s.optBoolean("enabled")).put("lastSync",s.optLong("lastSync")).put("pending",s.optJSONArray("pending")==null?0:s.getJSONArray("pending").length()).put("error",s.optBoolean("error"));}catch(Exception e){return new JSONObject();}}
    static synchronized void failure(Context c){try{JSONObject s=load(c);s.put("error",true);save(c,s);}catch(Exception ignored){}}
    static synchronized void clear(Context c){try{JSONObject s=load(c);s.remove("token");s.remove("publicKey");s.put("enabled",false).put("revision",-1);save(c,s);}catch(Exception ignored){}JobScheduler jobs=(JobScheduler)c.getSystemService(Context.JOB_SCHEDULER_SERVICE);jobs.cancel(PERIODIC);jobs.cancel(IMMEDIATE);ReminderReceiver.clear(c);}
    static void schedule(Context c,boolean immediate){
        if(!status(c).optBoolean("enabled"))return;JobScheduler scheduler=(JobScheduler)c.getSystemService(Context.JOB_SCHEDULER_SERVICE);ComponentName service=new ComponentName(c,NotificationStateJob.class);
        if(scheduler.getPendingJob(PERIODIC)==null)scheduler.schedule(new JobInfo.Builder(PERIODIC,service).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(15*60000L,5*60000L).setPersisted(true).setBackoffCriteria(30000,JobInfo.BACKOFF_POLICY_EXPONENTIAL).build());
        if(immediate)scheduler.schedule(new JobInfo.Builder(IMMEDIATE,service).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setMinimumLatency(1000).setBackoffCriteria(30000,JobInfo.BACKOFF_POLICY_EXPONENTIAL).build());
    }
    static synchronized void action(Context c,String hash,String action,String reminderAt) throws Exception {
        if(!hash.matches("[a-f0-9]{64}")||!Arrays.asList("read","unread","resolve","cancel","snooze","dismiss").contains(action))throw new JSONException("Invalid notice action");
        JSONObject s=load(c);if(!s.optBoolean("enabled"))return;JSONArray pending=s.optJSONArray("pending");if(pending==null)pending=new JSONArray();if(pending.length()>=100)throw new JSONException("Connect to synchronize pending actions");long seq=s.optLong("nextSeq",1);
        JSONObject intent=new JSONObject().put("id",UUID.randomUUID().toString()).put("seq",seq).put("notificationHash",hash).put("action",action).put("at",java.time.Instant.now().toString());if("snooze".equals(action))intent.put("reminderAt",reminderAt);
        pending.put(intent);s.put("pending",pending).put("nextSeq",seq+1);save(c,s);ReminderReceiver.optimistic(c,hash,action,reminderAt);schedule(c,true);
    }
    static void poll(Context c) throws Exception {
        JSONObject snapshot; synchronized(NotificationState.class){snapshot=load(c);}
        if(!snapshot.optBoolean("enabled"))return;
        JSONObject request=new JSONObject().put("p_device",snapshot.getString("device")).put("p_token",snapshot.getString("token")).put("p_revision",snapshot.optInt("revision",-1)).put("p_actions",snapshot.optJSONArray("pending"));
        HttpsURLConnection conn=(HttpsURLConnection)new URL("https://yjzgpspxvmimduuemxms.supabase.co/rest/v1/rpc/native_notification_poll").openConnection();conn.setRequestMethod("POST");conn.setConnectTimeout(12000);conn.setReadTimeout(15000);conn.setInstanceFollowRedirects(false);conn.setDoOutput(true);conn.setRequestProperty("apikey",snapshot.getString("publicKey"));conn.setRequestProperty("Content-Type","application/json");conn.setRequestProperty("Content-Profile","mf_next");conn.setRequestProperty("Accept-Profile","mf_next");
        try{try(OutputStream out=conn.getOutputStream()){out.write(request.toString().getBytes(StandardCharsets.UTF_8));}if(conn.getResponseCode()!=200)throw new IOException("Notification synchronization unavailable");ByteArrayOutputStream buffer=new ByteArrayOutputStream();try(InputStream in=conn.getInputStream()){byte[] chunk=new byte[8192];int count;while((count=in.read(chunk))!=-1){if(buffer.size()+count>2*1024*1024)throw new IOException("Notification response too large");buffer.write(chunk,0,count);}}JSONObject response=new JSONObject(buffer.toString("UTF-8"));
            acceptResponse(c,snapshot.optString("token"),response);
        }finally{conn.disconnect();}
    }
    private static synchronized void acceptResponse(Context c,String token,JSONObject response)throws Exception{JSONObject current=load(c);if(!token.equals(current.optString("token")))return;if(!response.optBoolean("authorized")){clear(c);return;}
                Set<String> ack=new HashSet<>();JSONArray a=response.optJSONArray("ack");if(a!=null)for(int i=0;i<a.length();i++)ack.add(a.getString(i));JSONArray pending=current.optJSONArray("pending"),remaining=new JSONArray();if(pending!=null)for(int i=0;i<pending.length();i++)if(!ack.contains(pending.getJSONObject(i).getString("id")))remaining.put(pending.getJSONObject(i));
                current.put("pending",remaining).put("lastSync",System.currentTimeMillis()).put("error",false);if(response.has("rows")&&!response.optBoolean("unchanged")){current.put("revision",response.getInt("revision"));ReminderReceiver.shared(c,response.getJSONArray("rows"),response.optJSONObject("preferences"),remaining);}else ReminderReceiver.preferences(c,response.optJSONObject("preferences"),remaining);save(c,current);
            
    }

}
