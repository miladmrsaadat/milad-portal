package ir.milad.portal.companion;

import android.Manifest;
import android.os.SystemClock;
import org.json.JSONObject;
import java.util.UUID;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.ArrayList;

/** On-device Persian draft input. Only lease metadata reaches the gateway. */
final class LocalDictation {
  static final int AUDIO_REQUEST=82;
  private static final String MIC=Manifest.permission.RECORD_AUDIO;
  private static final String UNAVAILABLE="تشخیص محلی فارسی در دسترس نیست. زبان فارسی آفلاین را در دستگاه بررسی کنید.";
  private final Sara activity;
  private volatile Claim claim;
  private final Button cancel,start;
  private final EditText draft;
  private final TextView note;
  private SpeechRecognizer current;
  private final Runnable timeout=()->finish("مهلت دیکته پایان یافت. پیش‌نویس حفظ شد.");

  LocalDictation(Sara activity,LinearLayout header,LinearLayout body,EditText draft){
    this.activity=activity;this.draft=draft;
    cancel=new Button(activity);cancel.setBackgroundColor(0xffa02140);cancel.setTextColor(0xffffffff);
    cancel.setVisibility(View.GONE);cancel.setOnClickListener(v->cancel());header.addView(cancel);
    start=new Button(activity);start.setText("دیکتهٔ فارسی روی دستگاه");body.addView(start);
    note=new TextView(activity);note.setTextColor(0xffbeffeb);note.setTextSize(15);
    note.setPadding(10,10,10,12);note.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
    body.addView(note);
    if(Build.VERSION.SDK_INT<31||!available()){
      start.setEnabled(false);
      note.setText("دیکته نیاز به اندروید ۱۲ یا بالاتر و موتور محلی دارد. تایپ همچنان فعال است.");
      return;
    }
    note.setText("با شروع، مجوز میکروفون از میزبان گرفته می‌شود. صدا و پیش‌نویس روی گوشی می‌مانند. Gemini Live غیرفعال است.");
    start.setOnClickListener(v->begin());
  }
  private boolean available(){
    try{return SpeechRecognizer.isOnDeviceRecognitionAvailable(activity);}
    catch(RuntimeException ex){return false;}
  }
  boolean running(){return claim!=null;}
  void permissionResult(){
    // Permission dialogs may pause the activity. Never reopen the mic on resume.
    note.setText(activity.checkSelfPermission(MIC)==PackageManager.PERMISSION_GRANTED?
      "برای شروع دیکته دوباره دکمه را بزنید.":"مجوز میکروفون داده نشد. تایپ همچنان فعال است.");
  }
  private void begin(){
    if(running()||Sara.active.get()||!activity.hasWindowFocus())return;
    if(Build.VERSION.SDK_INT<31||!available()){note.setText(UNAVAILABLE);return;}
    if(activity.threadId().isEmpty()||!activity.prefs.contains("token")){
      note.setText("ابتدا به میزبان وصل شوید و گفتگویی انتخاب کنید.");return;
    }
    if(activity.checkSelfPermission(MIC)!=PackageManager.PERMISSION_GRANTED){
      activity.requestPermissions(new String[]{MIC},AUDIO_REQUEST);return;
    }
    claim=new Claim();
    draft.setEnabled(false);start.setEnabled(false);
    activity.threads.setEnabled(false);activity.tasks.setEnabled(false);
    cancel.setText("انتظار برای مجوز میزبان · لغو");cancel.setVisibility(View.VISIBLE);
    note.setText("میکروفون هنوز خاموش است.");
    cancel.postDelayed(timeout,29000);
    Sara.network.execute(claim::requestLease);
  }
  private final class Claim {
    final String host=activity.prefs.getString("host","");
    final String token=activity.prefs.getString("token","");
    final String project=activity.prefs.getString("project","");
    final String thread=activity.threadId();
    final long deadline=SystemClock.elapsedRealtime()+29000;
    String lease;
    JSONObject post(boolean begin)throws Exception{
      JSONObject data=new JSONObject().put("action",begin?"voiceStart":"voiceStop")
          .put("threadId",thread).put("projectId",project);
      if(begin)data.put("consent",true).put("mode","local_dictation");
      else data.put("leaseId",lease);
      return activity.request(host,data.toString(),UUID.randomUUID().toString(),false,token);
    }
    void requestLease(){
      if(this!=claim||SystemClock.elapsedRealtime()>=deadline)return;
      try{
        JSONObject r=post(true);
        activity.runOnUiThread(()->{
          lease=r.optString("leaseId","");
          if(this!=claim){release();return;}
          if(lease.isEmpty()||r.optLong("expires",0)<=System.currentTimeMillis()||
             SystemClock.elapsedRealtime()>=deadline||!activity.hasWindowFocus()||
             !token.equals(activity.prefs.getString("token",""))||!thread.equals(activity.threadId())){
            finish("مجوز دیکته معتبر نیست. دوباره تلاش کنید.");return;
          }
          cancel.postDelayed(poll,2000);
          listen();
        });
      }catch(Exception error){
        activity.runOnUiThread(()->{
          if(this!=claim)return;
          if(error instanceof Sara.Expired)activity.invalidate();
          finish(error instanceof Sara.Conflict?"میکروفون در نشست دیگری فعال است. کمی بعد تلاش کنید.":
            "مجوز دیکته دریافت نشد. اتصال و نشست را بررسی کنید.");
        });
      }
    }
    final Runnable lost=()->{if(this==claim)finish("ارتباط با میزبان یا مجوز میکروفون قطع شد.");};
    final Runnable poll=()->{
      if(this!=claim)return;
      cancel.postDelayed(lost,3000);
      Sara.network.execute(()->{
        try{
          if(this!=claim)return;
          JSONObject state=activity.request(host,null,null,false,token,true);
          activity.runOnUiThread(()->check(state));
        }catch(Exception error){
          activity.runOnUiThread(()->{
            if(this!=claim)return;
            if(error instanceof Sara.Expired)activity.invalidate();
            lost.run();
          });
        }
      });
    };
    void check(JSONObject state){
      if(this!=claim)return;
      cancel.removeCallbacks(lost);
      if(!lease.equals(state.optString("activeLease",""))){lost.run();return;}
      cancel.postDelayed(poll,2000);
    }
    void release(){
      cancel.removeCallbacks(lost);
      cancel.removeCallbacks(poll);
      if(lease==null||lease.isEmpty())return;
      // A cancelled in-flight claim may arrive late. Return it without starting capture.
      Sara.network.execute(()->{try{post(false);}catch(Exception ignored){/* Host expires this lease. */}});
    }
  }
  private void listen(){
    try{
      SpeechRecognizer service=SpeechRecognizer.createOnDeviceSpeechRecognizer(activity);
      current=service;
      service.setRecognitionListener(new Session(service));
      Intent intent=new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
        .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        .putExtra(RecognizerIntent.EXTRA_LANGUAGE,"fa-IR")
        .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE,true)
        .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS,1);
      cancel.setText("● میکروفون فعال · توقف و لغو");cancel.setVisibility(View.VISIBLE);
      note.setText("برای لغو، دکمهٔ بالای صفحه را بزنید.");
      service.startListening(intent);
    }catch(RuntimeException ex){finish(UNAVAILABLE);}
  }
  void cancel(){if(running())finish("دیکته لغو شد. متن قبلی حفظ شد.");}
  private void finish(String reason){
    Claim ended=claim;claim=null;
    SpeechRecognizer old=current;current=null;
    cancel.removeCallbacks(timeout);
    if(old!=null){
      try{old.cancel();}catch(RuntimeException ignored){}
      try{old.destroy();}catch(RuntimeException ignored){}
    }
    if(ended!=null)ended.release();
    activity.threads.setEnabled(true);activity.tasks.setEnabled(true);
    cancel.setVisibility(View.GONE);draft.setEnabled(true);start.setEnabled(true);note.setText(reason);
  }
  private final class Session implements RecognitionListener {
    final SpeechRecognizer source;
    Session(SpeechRecognizer source){this.source=source;}
    public void onResults(Bundle data){
      if(current!=source)return;
      if(SystemClock.elapsedRealtime()>=claim.deadline){cancel();return;}
      ArrayList<String> choices=data==null?null:data.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
      if(choices==null||choices.isEmpty()||choices.get(0)==null||choices.get(0).trim().isEmpty()){
        finish("صدای واضحی تشخیص داده نشد. دوباره تلاش کنید.");return;
      }
      String phrase=choices.get(0).trim();
      finish("متن افزوده شد. پیش از ارسال آن را بررسی کنید.");
      if(draft.length()>0&&!Character.isWhitespace(draft.getText().charAt(draft.length()-1)))draft.append(" ");
      draft.append(phrase);draft.setSelection(draft.length());
    }
    public void onError(int error){
      if(current!=source)return;
      switch(error){
        case SpeechRecognizer.ERROR_NO_MATCH:
        case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:finish("صدای واضحی دریافت نشد.");break;
        case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:finish("دسترسی میکروفون رد شد.");break;
        case SpeechRecognizer.ERROR_AUDIO:
        case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:finish("میکروفون یا موتور گفتار در دسترس نیست.");break;
        default:finish(UNAVAILABLE);
      }
    }
    public void onEndOfSpeech(){if(current==source)cancel.setText("پردازش محلی · لغو");}
    public void onReadyForSpeech(Bundle extras){}
    public void onBeginningOfSpeech(){}
    public void onRmsChanged(float level){}
    public void onBufferReceived(byte[] bytes){}
    public void onPartialResults(Bundle data){}
    public void onEvent(int type,Bundle data){}
  }
}
