package co.misfinanzas.dev;

import android.app.Activity;
import android.content.*;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import org.json.*;
import java.io.*;
import java.util.*;
import java.util.function.Consumer;

/** User-initiated exports only; no storage permission, executable MIME or arbitrary filesystem path. */
final class DownloadExport {
    static final int PICK=2764;private final Activity activity;private ByteArrayOutputStream bytes;private String token,name,mime;private Consumer<JSONObject> completion;
    DownloadExport(Activity activity){this.activity=activity;}
    JSONObject start(JSONObject request)throws Exception{if(completion!=null)throw new IOException("Finish the current download first");name=request.getString("name");mime=request.getString("mime");if(!name.matches("[A-Za-z0-9_ .-]{1,120}")||name.contains("..")||!Arrays.asList("text/html","text/csv","application/json","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet").contains(mime))throw new IOException("Invalid download");bytes=new ByteArrayOutputStream();token=UUID.randomUUID().toString();return new JSONObject().put("downloadToken",token);}
    void chunk(JSONObject request)throws Exception{check(request);byte[] chunk=Base64.decode(request.getString("data"),Base64.NO_WRAP);if(chunk.length>24000||bytes.size()+chunk.length>32*1024*1024)throw new IOException("Export too large");bytes.write(chunk);}
    private void check(JSONObject request)throws Exception{if(bytes==null||!Objects.equals(token,request.getString("downloadToken")))throw new IOException("Invalid download session");}
    void finish(JSONObject request,Consumer<JSONObject> callback)throws Exception{check(request);completion=callback;if(Build.VERSION.SDK_INT>=29){ContentValues values=new ContentValues();values.put(MediaStore.Downloads.DISPLAY_NAME,name);values.put(MediaStore.Downloads.MIME_TYPE,mime);values.put(MediaStore.Downloads.RELATIVE_PATH,Environment.DIRECTORY_DOWNLOADS+"/MisFinanzas");values.put(MediaStore.Downloads.IS_PENDING,1);Uri uri=activity.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI,values);if(uri==null)throw new IOException("Could not create export");try{write(uri);values.clear();values.put(MediaStore.Downloads.IS_PENDING,0);activity.getContentResolver().update(uri,values,null,null);done(true);}catch(Exception e){activity.getContentResolver().delete(uri,null,null);done(false);}}else{Intent choose=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mime).putExtra(Intent.EXTRA_TITLE,name);activity.startActivityForResult(choose,PICK);}}
    private void write(Uri uri)throws Exception{try(OutputStream out=activity.getContentResolver().openOutputStream(uri,"w")){if(out==null)throw new IOException("Download unavailable");bytes.writeTo(out);out.flush();}}
    void result(int result,Intent data){try{if(result!=Activity.RESULT_OK||data==null||data.getData()==null){done(false);return;}write(data.getData());done(true);}catch(Exception e){done(false);}}
    private void done(boolean saved){Consumer<JSONObject> callback=completion;completion=null;bytes=null;token=null;try{if(callback!=null)callback.accept(saved?new JSONObject().put("saved",true):new JSONObject().put("error","Descarga cancelada o no guardada; se conserva la información original"));}catch(JSONException ignored){}}
    void close(){done(false);}
}
