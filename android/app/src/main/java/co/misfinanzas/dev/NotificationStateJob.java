package co.misfinanzas.dev;

import android.app.job.JobService;
import android.app.job.JobParameters;

/** Uses Android's existing scheduler: no permanent service or exact-alarm permission. */
public final class NotificationStateJob extends JobService {
    private volatile boolean stopped;
    @Override public boolean onStartJob(JobParameters parameters){
        stopped=false;
        new Thread(()->{boolean retry=false;try{NotificationState.poll(getApplicationContext());}catch(Exception e){retry=true;NotificationState.failure(getApplicationContext());}if(!stopped)jobFinished(parameters,retry);},"mf-notice-state").start();
        return true;
    }
    @Override public boolean onStopJob(JobParameters parameters){stopped=true;return true;}
}
