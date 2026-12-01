package co.misfinanzas.dev;

import android.app.*;
import android.app.job.JobScheduler;
import android.content.*;
import android.os.Bundle;
import android.util.Base64;
import org.json.*;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;

/** Isolated emulator proof. Never distributed and never sends requests to production. */
public final class NativeNoticeProof extends Instrumentation {
    private Bundle args;
    @Override public void onCreate(Bundle arguments){super.onCreate(arguments);args=arguments;start();}
    private Object call(String owner,String method,Class<?>[] types,Object... values)throws Exception{Class<?> cls=Class.forName("co.misfinanzas.dev."+owner,true,getTargetContext().getClassLoader());Method m=cls.getDeclaredMethod(method,types);m.setAccessible(true);return m.invoke(null,values);}
    private void check(boolean condition,String message){if(!condition)throw new AssertionError(message);}
    @Override public void onStart(){Bundle result=new Bundle();try{Context c=getTargetContext();String mode=args.getString("mode","apply"),token="a".repeat(64);JSONObject response=new JSONObject(new String(Base64.decode(args.getString("response","e30="),Base64.NO_WRAP),StandardCharsets.UTF_8));
        if(mode.equals("seed")){call("NotificationState","prepare",new Class[]{Context.class,String.class},c,"b".repeat(64));JSONObject state=(JSONObject)call("NotificationState","load",new Class[]{Context.class},c);state.put("enabled",true).put("device","55555555-5555-4555-8555-555555555555").put("token",token).put("publicKey","sb_publishable_synthetic_only").put("nextSeq",1).put("pending",new JSONArray());call("NotificationState","save",new Class[]{Context.class,JSONObject.class},c,state);}
        if(!mode.equals("status"))call("NotificationState","acceptResponse",new Class[]{Context.class,String.class,JSONObject.class},c,token,response);
        if(mode.equals("read")){String hash=args.getString("hash");call("NotificationState","action",new Class[]{Context.class,String.class,String.class,String.class},c,hash,"read",null);JobScheduler jobs=(JobScheduler)c.getSystemService(Context.JOB_SCHEDULER_SERVICE);jobs.cancel(27061);jobs.cancel(27062);}
        NotificationManager manager=(NotificationManager)c.getSystemService(Context.NOTIFICATION_SERVICE);int count=manager.getActiveNotifications().length;check(count==Integer.parseInt(args.getString("expected","0")),"Unexpected native notification count "+count);
        for(android.service.notification.StatusBarNotification posted:manager.getActiveNotifications()){Notification n=posted.getNotification();check(n.visibility==Notification.VISIBILITY_PRIVATE,"Lock-screen privacy differs");check("MisFinanzas".contentEquals(n.extras.getCharSequence(Notification.EXTRA_TITLE)),"Brand differs");check(n.contentIntent!=null&&n.contentIntent.isImmutable(),"Unsafe navigation intent");check(n.actions!=null&&n.actions.length==3,"Quick actions unavailable");}
        String sealed=c.getSharedPreferences("mf_shared_notices_v1",Context.MODE_PRIVATE).getString("sealed","");check(!sealed.contains(token)&&!sealed.contains("\"pending\""),"Native secret or outbox stored in plaintext");JSONObject state=(JSONObject)call("NotificationState","load",new Class[]{Context.class},c);JSONArray pending=state.optJSONArray("pending");result.putString("outbox",Base64.encodeToString((pending==null?"[]":pending.toString()).getBytes(StandardCharsets.UTF_8),Base64.NO_WRAP));result.putString("pending",Integer.toString(pending==null?0:pending.length()));result.putString("passed","true");sendStatus(0,result);finish(Activity.RESULT_OK,result);
    }catch(Throwable error){result.putString("passed","false");result.putString("error",error.getClass().getSimpleName()+": "+String.valueOf(error.getMessage()));finish(Activity.RESULT_CANCELED,result);}}
}
