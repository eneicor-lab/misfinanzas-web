package co.misfinanzas.dev;

import android.app.Activity;
import android.os.Bundle;
import android.content.pm.ApplicationInfo;
import android.util.Log;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.view.WindowManager;
import android.view.WindowInsets;
import android.os.Build;
import android.widget.FrameLayout;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.util.Collections;
import androidx.webkit.WebViewAssetLoader.AssetsPathHandler;

/** Packaged MisFinanzas client with trusted-origin native bridges. */
public final class MainActivity extends Activity {
    private WebView webView;
    private BiometricAccess biometric;
    private DownloadExport downloads;
    private android.webkit.ValueCallback<android.net.Uri[]> fileChoice;private boolean systemPicker;
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
        biometric = new BiometricAccess(this);
        downloads = new DownloadExport(this);
        webView = new WebView(this);
        FrameLayout root = new FrameLayout(this);
        root.addView(webView, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= 30 && webView != null) {
                android.graphics.Insets safe = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                FrameLayout.LayoutParams layout = (FrameLayout.LayoutParams) webView.getLayoutParams();
                layout.setMargins(safe.left, safe.top, safe.right, safe.bottom);
                webView.setLayoutParams(layout);
            }
            return insets;
        });
        root.requestApplyInsets();
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", new AssetsPathHandler(this)).build();
        webView.setWebChromeClient(new android.webkit.WebChromeClient(){@Override public boolean onShowFileChooser(WebView view,android.webkit.ValueCallback<android.net.Uri[]> callback,FileChooserParams parameters){if(fileChoice!=null)fileChoice.onReceiveValue(null);fileChoice=callback;systemPicker=true;try{startActivityForResult(new android.content.Intent(android.content.Intent.ACTION_OPEN_DOCUMENT).addCategory(android.content.Intent.CATEGORY_OPENABLE).setType("application/json"),2765);return true;}catch(Exception e){systemPicker=false;fileChoice=null;callback.onReceiveValue(null);return true;}}});
        webView.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                boolean debug = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
                if (debug && "https://appassets.androidplatform.net/assets/index.html".equals(url)) {
                    probePrivateApp(0);
                }
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return loader.shouldInterceptRequest(request.getUrl());
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !"appassets.androidplatform.net".equals(request.getUrl().getHost());
            }
        });
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(webView,"MF_BIO",Collections.singleton("https://appassets.androidplatform.net"),(view,message,origin,isMainFrame,reply)->{
                if(!isMainFrame||!"https".equals(origin.getScheme())||!"appassets.androidplatform.net".equals(origin.getHost()))return;
                try{org.json.JSONObject request=new org.json.JSONObject(message.getData());String id=request.getString("id");if(id.length()>80)return;biometric.handle(request,response->{try{response.put("id",id);reply.postMessage(response.toString());}catch(Exception ignored){}});}catch(Exception ignored){}
            });
            WebViewCompat.addWebMessageListener(webView,"MF_NATIVE",Collections.singleton("https://appassets.androidplatform.net"),(view,message,origin,isMainFrame,reply)->{
                if(!isMainFrame||!"https".equals(origin.getScheme())||!"appassets.androidplatform.net".equals(origin.getHost()))return;
                try {
                    org.json.JSONObject data=new org.json.JSONObject(message.getData());
                    String requestId=data.optString("id");if(requestId.length()>80)return;
                    org.json.JSONObject response=new org.json.JSONObject().put("id",requestId);
                    if("enable".equals(data.optString("type"))) {
                        if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)!=android.content.pm.PackageManager.PERMISSION_GRANTED)requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS},17);
                    } else if("prepareState".equals(data.optString("type")))response.put("registration",NotificationState.prepare(this,data.getString("owner")));
                    else if("activateState".equals(data.optString("type")))NotificationState.activate(this,data);
                    else if("stateStatus".equals(data.optString("type"))){org.json.JSONObject status=NotificationState.status(this);status.put("permission",((android.app.NotificationManager)getSystemService(NOTIFICATION_SERVICE)).areNotificationsEnabled());response.put("status",status);}
                    else if("downloadStart".equals(data.optString("type")))response.put("downloadToken",downloads.start(data).getString("downloadToken"));
                    else if("downloadChunk".equals(data.optString("type")))downloads.chunk(data);
                    else if("downloadFinish".equals(data.optString("type"))){systemPicker=true;downloads.finish(data,result->{systemPicker=false;try{result.put("id",requestId);reply.postMessage(result.toString());}catch(Exception ignored){}});return;}
                    else if("notificationSettings".equals(data.optString("type"))){startActivity(new android.content.Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE,getPackageName()));}
                    else if("clearState".equals(data.optString("type")))NotificationState.clear(this);
                    else if("syncState".equals(data.optString("type")))NotificationState.schedule(this,true);
                    else if("noticeRoute".equals(data.optString("type"))){String hash=getIntent().getStringExtra("mf_notice");if(hash!=null&&hash.matches("[a-f0-9]{64}")){response.put("notificationHash",hash);response.put("module",getIntent().getStringExtra("mf_module"));getIntent().removeExtra("mf_notice");}}
                    else if("replace".equals(data.optString("type")))ReminderReceiver.replace(this,data.getJSONArray("rows").toString());
                    if(!requestId.isEmpty())reply.postMessage(response.toString());
                } catch(Exception ignored){try{org.json.JSONObject request=new org.json.JSONObject(message.getData());reply.postMessage(new org.json.JSONObject().put("id",request.optString("id")).put("error","No se pudo actualizar el estado de notificaciones del dispositivo").toString());}catch(Exception malformed){}}
            });
        }
        webView.loadUrl("https://appassets.androidplatform.net/assets/index.html");
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0 && getIntent().getBooleanExtra("mf_qa_notification",false)) {
            try { ReminderReceiver.replace(this,"[{\"id\":\"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\",\"at\":"+(System.currentTimeMillis()+2000)+"}]"); }
            catch(org.json.JSONException ignored){throw new IllegalStateException("Synthetic reminder QA rejected");}
        }
    }
    /** Synthetic local-only probe requires an explicit debug intent; never runs in release. */
    private void probePrivateApp(int attempt) {
        boolean debug = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        if (!debug || !getIntent().getBooleanExtra("mf_qa_unlock", false) || webView == null) return;
        webView.evaluateJavascript(
            "(function(){try{if(!window.MF_VAULT_READY)return false;var f=document.getElementById('vaultForm');if(!MF_VAULT.unlocked&&!f.dataset.qaSubmitted){f.dataset.qaSubmitted='true';document.getElementById('vaultPassword').value='Synthetic+Vault!123';document.getElementById('vaultConfirmation').value='Synthetic+Vault!123';f.requestSubmit();return false;}if(!window.MF_APP_READY)return false;MF_VAULT.storage.setItem('mf_qa_privacy_probe','SYNTHETIC_PRIVATE_PROBE');var raw=localStorage.getItem('mf_private_vault_v1'),a=document.getElementById('mfPrivateApp').contentWindow;return Boolean(window.isSecureContext&&navigator.locks&&raw&&!raw.includes('SYNTHETIC_PRIVATE_PROBE')&&localStorage.getItem('mf_qa_privacy_probe')===null&&a.MF_APP_ENGINE.check(a.MF_APP_STORE.read().state))}catch(e){return false}})()",
            result -> { if ("true".equals(result)) Log.i("MisFinanzasQA", "web_ready=true encrypted_storage=true");
                else if (attempt < 25 && webView != null) webView.postDelayed(() -> probePrivateApp(attempt + 1), 500);
                else Log.i("MisFinanzasQA", "web_ready=false"); });
    }
    @Override protected void onResume(){super.onResume();NotificationState.schedule(this,true);try{ReminderReceiver.deliver(this);}catch(Exception ignored){}}
    @Override protected void onNewIntent(android.content.Intent intent){super.onNewIntent(intent);setIntent(intent);if(webView!=null)webView.evaluateJavascript("window.dispatchEvent(new Event('mf:native-notice'))",null);}
    @Override protected void onPause() {
        if (!systemPicker&&webView != null) webView.evaluateJavascript("if(window.MF_PRIVATE_LOCK)MF_PRIVATE_LOCK()", null);
        super.onPause();
    }
    /** Preserve the same in-app navigation behavior as the web version. */
    @Override public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }
    @Override protected void onActivityResult(int requestCode,int resultCode,android.content.Intent data){super.onActivityResult(requestCode,resultCode,data);if(requestCode==DownloadExport.PICK){systemPicker=false;downloads.result(resultCode,data);}if(requestCode==2765){systemPicker=false;if(fileChoice!=null){fileChoice.onReceiveValue(resultCode==RESULT_OK&&data!=null&&data.getData()!=null?new android.net.Uri[]{data.getData()}:null);fileChoice=null;}}}
    @Override protected void onDestroy() {
        if(fileChoice!=null){fileChoice.onReceiveValue(null);fileChoice=null;}if(downloads!=null)downloads.close();
        if (webView != null) { webView.destroy(); webView = null; }
        super.onDestroy();
    }
}

