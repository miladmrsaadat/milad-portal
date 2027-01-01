package ir.milad.portal.companion;
import android.app.*;
import android.os.Bundle;
import android.content.*;
import android.widget.*;
import android.view.*;
import android.security.keystore.*;
import android.util.Base64;
import android.provider.Settings;
import android.net.Uri;
import java.net.*;
import java.io.*;
import java.security.KeyStore;
import java.util.UUID;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import org.json.*;

public class Sara extends Activity {
  LocalDictation dictation;
  SharedPreferences prefs;
  LinearLayout body;
  TextView status,history,sharedPreview;
  Button sharedSubmit,sharedDiscard;
  EditText host,code,text;
  Spinner threads,tasks;
  JSONObject snapshot;
  static final java.util.concurrent.Executor network=java.util.concurrent.Executors.newSingleThreadExecutor();
  static final java.util.concurrent.atomic.AtomicBoolean active=new java.util.concurrent.atomic.AtomicBoolean();
  static final String expired="مجوز منقضی یا لغو شد. به همان پروژه وصل شوید و تاریخچه را بررسی کنید.";
  static class Expired extends IOException { private static final long serialVersionUID=1L; }
  void invalidate(){
    prefs.edit().remove("token").remove("expires").commit();
    snapshot=null;history.setText("");threads.setAdapter(null);tasks.setAdapter(null);
    host.setEnabled(!prefs.contains("pending"));code.setText("");status.setText(expired);
  }
  TextView label(String s){
    TextView t=new TextView(this);t.setTextColor(0xffbeffeb);t.setTextSize(16);t.setText(s);t.setPadding(10,12,10,12);body.addView(t);return t;
  }
  EditText input(String hint){EditText v=new EditText(this);v.setHint(hint);body.addView(v);return v;}
  Button button(String name,Runnable fn){Button b=new Button(this);b.setText(name);body.addView(b);b.setOnClickListener(v->{if(dictation!=null&&dictation.running())return;if(!active.get())fn.run();else status.setText("ارتباط قبلی هنوز پایان نیافته است");});return b;}
  public void onCreate(Bundle state){
    super.onCreate(state);getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
    prefs=getSharedPreferences("companion",MODE_PRIVATE);
    ScrollView scroll=new ScrollView(this);body=new LinearLayout(this);body.setOrientation(LinearLayout.VERTICAL);
    body.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);body.setBackgroundColor(0xff081b27);
    LinearLayout panel=new LinearLayout(this);panel.setOrientation(LinearLayout.VERTICAL);
    panel.setBackgroundColor(0xff081b27);scroll.addView(body);
    setContentView(panel);
    panel.setOnApplyWindowInsetsListener((v,insets)->{
      android.graphics.Rect edges=dialogInsets(insets);
      v.setPadding(edges.left,edges.top,edges.right,edges.bottom);return insets;
    });
    body.setPadding(38,20,38,40);
    label("سارا  /  MILAD AI TEAM");
    try { label(getPackageManager().getPackageInfo(getPackageName(),0).versionName); }
    catch(android.content.pm.PackageManager.NameNotFoundException ignored){}
    status=label("اتصال خصوصی به میزبان");
    host=input("https://نشانی خصوصی");host.setText(prefs.getString("host",""));host.setEnabled(!prefs.contains("token")&&!prefs.contains("pending"));
    code=input("کد یک‌بارمصرف پورتال");code.setInputType(129);code.setSaveEnabled(false);
    button("جفت‌سازی",()->send("exchange"));button("دریافت گفتگو و نتیجه",()->send("read"));
    threads=new Spinner(this);body.addView(threads);
    threads.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener(){
      public void onNothingSelected(AdapterView<?> a){}
      public void onItemSelected(AdapterView<?> a,View v,int p,long id){showHistory();}
    });
    history=label("");tasks=new Spinner(this);body.addView(tasks);
    text=input("متن درخواست یا عنوان تسک");text.setSaveEnabled(false);
    dictation=new LocalDictation(this,panel,body,text);
    panel.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));
    button("گفتگوی جدید",()->send("thread"));button("ثبت پیام",()->send("message"));
    sharedPreview=label("");
    sharedSubmit=button("ثبت متن اشتراکی به‌عنوان تسک",()->send("sharedTask"));
    sharedDiscard=button("برداشتن متن اشتراکی",()->{
      if(prefs.edit().remove("sharedDraft").commit())showSharedDraft();
      else status.setText("حذف پیش‌نویس اشتراکی ممکن نشد");
    });
    button("توپ · ثبت تسک",()->send("task"));button("اصلاح تسک انتخابی",()->send("edit"));
    button("ساخت گزارش",()->send("report"));button("ارسال مجدد از صف",()->send("retry"));
    button("حذف مورد در صف",()->new AlertDialog.Builder(this).setMessage("فقط از گوشی حذف شود؟ ممکن است قبلاً در سرور ثبت شده باشد.").setPositiveButton("بله",(d,w)->{prefs.edit().remove("pending").remove("pendingShare").commit();showSharedDraft();host.setEnabled(!prefs.contains("token"));}).setNegativeButton("لغو",null).show());
    button("نمایش میان‌بر شناور",()->{
      if(Settings.canDrawOverlays(this))startForegroundService(new Intent(this,Orb.class));
      else startActivity(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,Uri.parse("package:"+getPackageName())));
    });
    button("توقف میان‌بر",()->stopService(new Intent(this,Orb.class)));
    button("قطع نشست روی گوشی",()->{
      if(prefs.contains("pending")){status.setText("ابتدا صف را بررسی کنید");return;}
      prefs.edit().remove("host").remove("token").remove("expires").remove("project").commit();
      stopService(new Intent(this,Orb.class));recreate();
    });
    showSharedDraft();
    acceptShare(getIntent());
    if(prefs.contains("token"))send("read");
  }
  @Override protected void onNewIntent(Intent intent){
    super.onNewIntent(intent);
    acceptShare(intent);
  }
  void acceptShare(Intent intent){
    if(intent==null||!Intent.ACTION_SEND.equals(intent.getAction())||!"text/plain".equals(intent.getType()))return;
    setIntent(new Intent(this,Sara.class).setAction(Intent.ACTION_MAIN));
    CharSequence incoming=intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
    if(incoming==null)return;
    String candidate=incoming.toString().trim();
    if(candidate.isEmpty()||candidate.length()>2000){
      status.setText("متن اشتراکی باید بین ۱ تا ۲۰۰۰ نویسه باشد");
      return;
    }
    boolean existing=prefs.contains("sharedDraft");
    new AlertDialog.Builder(this).setTitle("پیش‌نویس اشتراکی")
      .setMessage(existing?"پیش‌نویس اشتراکی قبلی جایگزین شود؟\n\n"+candidate:candidate)
      .setNegativeButton("لغو",null)
      .setPositiveButton("نگهداری محلی",(dialog,choice)->{
        if(active.get()||prefs.contains("pendingShare")){status.setText("ابتدا وضعیت اشتراک در صف را بررسی کنید");return;}
        try{
          if(!prefs.edit().putString("sharedDraft",crypt(candidate,true)).commit())throw new IOException();
          showSharedDraft();
        }catch(Exception e){status.setText("ذخیرهٔ امن متن ممکن نشد");}
      }).show();
  }
  void showSharedDraft(){
    String value="";
    try{
      if(prefs.contains("sharedDraft"))value=crypt(prefs.getString("sharedDraft",""),false);
    }catch(Exception e){status.setText("خواندن پیش‌نویس اشتراکی ممکن نشد");}
    boolean visible=!value.isEmpty();
    sharedPreview.setText(value);
    sharedPreview.setVisibility(visible?View.VISIBLE:View.GONE);
    sharedSubmit.setVisibility(visible?View.VISIBLE:View.GONE);
    sharedDiscard.setVisibility(visible?View.VISIBLE:View.GONE);
    sharedDiscard.setEnabled(!prefs.contains("pendingShare"));
  }
  android.graphics.Rect dialogInsets(WindowInsets insets){
    if(android.os.Build.VERSION.SDK_INT>=30){
      android.graphics.Insets i=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
      return new android.graphics.Rect(i.left,i.top,i.right,i.bottom);
    }
    return new android.graphics.Rect();
  }
  @Override public void onPause(){
    if(dictation!=null)dictation.cancel();
    super.onPause();
  }
  @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] grants){
    super.onRequestPermissionsResult(request,permissions,grants);
    if(request==LocalDictation.AUDIO_REQUEST&&dictation!=null)dictation.permissionResult();
  }
  String crypt(String value,boolean save)throws Exception{
    KeyStore store=KeyStore.getInstance("AndroidKeyStore");store.load(null);
    if(!store.containsAlias("milad1")){
      KeyGenerator gen=KeyGenerator.getInstance("AES","AndroidKeyStore");
      gen.init(new KeyGenParameterSpec.Builder("milad1",3).setBlockModes("GCM").setEncryptionPaddings("NoPadding").build());gen.generateKey();
    }
    SecretKey key=(SecretKey)store.getKey("milad1",null);Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
    if(save){c.init(Cipher.ENCRYPT_MODE,key);return Base64.encodeToString(c.getIV(),2)+"."+Base64.encodeToString(c.doFinal(value.getBytes("UTF-8")),2);}
    int split=value.indexOf('.');
    c.init(Cipher.DECRYPT_MODE,key,new GCMParameterSpec(128,Base64.decode(value.substring(0,split),2)));
    return new String(c.doFinal(Base64.decode(value.substring(split+1),2)),"UTF-8");
  }
  JSONObject request(String base,String body,String key,boolean pair)throws Exception{
    return request(base,body,key,pair,prefs.getString("token",""));
  }
  static class Conflict extends IllegalStateException {
    private static final long serialVersionUID=1L;
    Conflict(){super("تعارض نسخه یا شناسهٔ ارسال. گفتگو را تازه کنید و پیش از حذف مورد محلی، نتیجه را بررسی کنید.");}
  }
  JSONObject request(String base,String body,String key,boolean pair,String encryptedToken)throws Exception{
    return request(base,body,key,pair,encryptedToken,false);
  }
  JSONObject request(String base,String body,String key,boolean pair,String encryptedToken,boolean voicePoll)throws Exception{
    URL u=new URL(base);
    if(!u.getProtocol().equals("https")||u.getHost().isEmpty()||u.getUserInfo()!=null||u.getQuery()!=null||u.getRef()!=null||!u.getPath().isEmpty())throw new IOException();
    HttpURLConnection con=(HttpURLConnection)new URL(base+"/api/v1/sara").openConnection();
    try{
      if(voicePoll)con.setRequestProperty("X-Sara-Voice","1");
      con.setConnectTimeout(voicePoll?1300:6000);con.setReadTimeout(voicePoll?1500:10000);con.setInstanceFollowRedirects(false);con.setUseCaches(false);
      if(pair)con.setRequestProperty("X-Sara-Pair","1");
      else con.setRequestProperty("Authorization","Bearer "+crypt(encryptedToken,false));
      if(body!=null){
        con.setRequestMethod("POST");con.setDoOutput(true);con.setRequestProperty("Content-Type","application/json");con.setRequestProperty("Idempotency-Key",key);
        try(OutputStream out=con.getOutputStream()){out.write(body.getBytes("UTF-8"));}
      }
      int response=con.getResponseCode();
      if(!pair&&(response==403||response==401))throw new Expired();
      if(response==409)throw new Conflict();
      if(response/100!=2)throw new IllegalStateException("رد درخواست · "+con.getResponseCode());
      StringBuilder b=new StringBuilder();
      try(BufferedReader r=new BufferedReader(new InputStreamReader(con.getInputStream(),"UTF-8"))){String line;while((line=r.readLine())!=null)b.append(line);}
      return new JSONObject(b.toString());
    }finally{con.disconnect();}
  }
  JSONObject selected(String field,Spinner v)throws Exception{return snapshot.getJSONArray(field).getJSONObject(v.getSelectedItemPosition());}
  void showHistory(){
    try{
      String id=selected("threads",threads).getString("id");StringBuilder b=new StringBuilder();
      for(String group:new String[]{"messages","jobs"}){
        JSONArray a=snapshot.getJSONArray(group);
        for(int i=0;i<a.length();i++){
          JSONObject row=a.getJSONObject(i);if(!id.equals(row.getString("threadId")))continue;
          b.append(row.optString("text",row.optString("status"))).append("\n");
          if(row.has("fileId")){
            JSONArray files=snapshot.getJSONArray("files");
            for(int j=0;j<files.length();j++)if(files.getJSONObject(j).getString("id").equals(row.getString("fileId")))b.append(files.getJSONObject(j).getString("body")).append("\n");
          }
        }
      }
      history.setText(b.toString());
    }catch(Exception e){history.setText("");}
  }
  void populate(Spinner view,String field,String wanted)throws Exception{
    JSONArray a=snapshot.getJSONArray(field);String[] titles=new String[a.length()];
    for(int i=0;i<titles.length;i++)titles[i]=a.getJSONObject(i).getString("title");
    view.setAdapter(new ArrayAdapter<String>(this,android.R.layout.simple_spinner_dropdown_item,titles));
    for(int i=0;i<titles.length;i++)if(wanted.equals(a.getJSONObject(i).getString("id"))){view.setSelection(i);return;}
    if(titles.length>0)view.setSelection(titles.length-1);
  }
  String threadId(){
    try{return selected("threads",threads).getString("id");}catch(Exception e){return "";}
  }
  void send(String action){
    boolean pair=action.equals("exchange"),read=action.equals("read"),retry=action.equals("retry"),share=action.equals("sharedTask");
    if(retry&&!prefs.contains("pending")){status.setText("صف خالی است");return;}
    if(!pair&&!prefs.contains("token")){status.setText("ابتدا به پروژه وصل شوید");return;}
    if(!pair&&prefs.getLong("expires",Long.MAX_VALUE)<=System.currentTimeMillis()){invalidate();return;}
    if(!pair&&!retry&&!read&&prefs.contains("pending")){status.setText("ابتدا مورد قبلی صف را بررسی کنید");return;}
    if(pair&&prefs.contains("token")){status.setText("ابتدا نشست قبلی را قطع کنید");return;}
    String address=pair?host.getText().toString().trim().replaceAll("/+$",""):prefs.getString("host","");
    JSONObject x=new JSONObject();
    try{
      x.put("action",share?"task":action);
      if(pair)x.put("code",code.getText().toString().trim());
      else if(!read&&!retry){
        if(!prefs.contains("token"))throw new Exception();
        String value=text.getText().toString().trim();
        if(share){
          String draft=crypt(prefs.getString("sharedDraft",""),false);
          x.put("notes",draft);
          value=draft.split("\n",2)[0].trim();
          if(value.length()>300)value="متن اشتراک‌گذاری‌شده";
        }
        if(!action.equals("report")&&(value.isEmpty()||value.length()>(action.equals("thread")?120:300)))throw new Exception();
        x.put("projectId",prefs.getString("project","")).put("route","local");
        if(!action.equals("report"))x.put("text",value);
        if(!action.equals("thread"))x.put("threadId",selected("threads",threads).getString("id"));
        if(action.equals("edit")){JSONObject task=selected("tasks",tasks);x.put("taskId",task.getString("id")).put("revision",task.getLong("revision"));}
      }
    }catch(Exception e){status.setText("انتخاب پروژه، گفتگو و متن را بررسی کنید");return;}
    final String chosen=action.equals("thread")?"":threadId();
    String oldTask="";
    try{oldTask=selected("tasks",tasks).getString("id");}catch(Exception ignored){}
    final String picked=oldTask;
    if(!active.compareAndSet(false,true))return;
    status.setText("در حال ارتباط…");text.setEnabled(false);threads.setEnabled(false);tasks.setEnabled(false);
    host.setEnabled(false);code.setEnabled(false);
    network.execute(()->{
      String receipt="",target=chosen;
      try{
        if(!read){
          String key=UUID.randomUUID().toString(),body=x.toString();
          if(retry){String item=crypt(prefs.getString("pending",""),false);key=item.substring(0,36);body=item.substring(36);}
          else if(!pair){
            SharedPreferences.Editor pending=prefs.edit().putString("pending",crypt(key+body,true));
            if(share)pending.putBoolean("pendingShare",true);
            if(!pending.commit())throw new IOException();
          }
          if(retry){
            JSONObject saved=new JSONObject(body);
            if(!saved.getString("projectId").equals(prefs.getString("project","")))throw new IllegalStateException("صف متعلق به پروژهٔ دیگری است");
            target=saved.optString("threadId",chosen);
          }
          JSONObject r=request(address,body,key,pair);
          if(pair){
            if(prefs.contains("pending")&&!r.getString("projectId").equals(prefs.getString("project","")))
              throw new IllegalStateException("پروژه متفاوت است. مجوز تازه را در پورتال باطل و کد پروژهٔ قبلی را دریافت کنید.");
            if(!prefs.edit().putLong("expires",r.getLong("expires")).putString("token",crypt(r.getString("token"),true)).putString("host",address).putString("project",r.getString("projectId")).commit())throw new IOException();
          }else{
            receipt=r.getJSONObject("receipt").getString("id");
            target=r.optString("threadId",target);
            boolean deliveredShare=share||(retry&&prefs.getBoolean("pendingShare",false));
            SharedPreferences.Editor completed=prefs.edit().remove("pending").remove("pendingShare");
            if(deliveredShare)completed.remove("sharedDraft");
            if(!completed.commit())throw new IOException();
            if(deliveredShare)runOnUiThread(()->showSharedDraft());
            else if(!retry&&x.has("text"))runOnUiThread(()->text.setText(""));
          }
        }
        JSONObject fresh=request(address,null,null,false);
        String ack=receipt,focus=target;
        runOnUiThread(()->{
          snapshot=fresh;host.setEnabled(false);code.setText("");
          try{populate(threads,"threads",focus);populate(tasks,"tasks",picked);
          showHistory();status.setText("متصل · "+fresh.getJSONArray("projects").getJSONObject(0).getString("title")+" "+ack+(prefs.contains("pending")?" · صف را بررسی کنید":""));}
          catch(Exception e){status.setText("پاسخ ناسازگار");}
        });
      }catch(Exception e){
        if(e instanceof Expired)runOnUiThread(()->invalidate());
        String msg=!receipt.isEmpty()?"ثبت قطعی، بروزرسانی ناموفق · "+receipt+(e instanceof Expired?" · "+expired:""):e instanceof Expired?expired:e instanceof IllegalStateException?e.getMessage():"آفلاین یا خطای دسترسی · وضعیت صف را بررسی کنید";
        runOnUiThread(()->status.setText(msg));
      }finally{runOnUiThread(()->{
        active.set(false);text.setEnabled(true);threads.setEnabled(true);tasks.setEnabled(true);
        host.setEnabled(!prefs.contains("token")&&!prefs.contains("pending"));code.setEnabled(true);
        if(prefs.contains("token"))code.setText("");
        showSharedDraft();
      });}
    });
  }
}
