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
  SharedPreferences prefs;
  LinearLayout body;
  TextView status,history;
  EditText host,code,text;
  Spinner threads,tasks;
  JSONObject snapshot;
  boolean busy;
  TextView label(String s){
    TextView t=new TextView(this);t.setTextColor(0xffbeffeb);t.setTextSize(16);t.setText(s);t.setPadding(10,12,10,12);body.addView(t);return t;
  }
  EditText input(String hint){EditText v=new EditText(this);v.setHint(hint);body.addView(v);return v;}
  void button(String name,Runnable fn){Button b=new Button(this);b.setText(name);body.addView(b);b.setOnClickListener(v->{if(!busy)fn.run();});}
  public void onCreate(Bundle state){
    super.onCreate(state);getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
    prefs=getSharedPreferences("companion",MODE_PRIVATE);
    ScrollView scroll=new ScrollView(this);body=new LinearLayout(this);body.setOrientation(LinearLayout.VERTICAL);
    body.setPadding(38,100,38,100);body.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);body.setBackgroundColor(0xff081b27);
    scroll.addView(body);setContentView(scroll);
    label("سارا  /  MILAD AI TEAM");status=label("اتصال خصوصی به میزبان");
    host=input("https://نشانی خصوصی");host.setText(prefs.getString("host",""));host.setEnabled(!prefs.contains("token"));
    code=input("کد یک‌بارمصرف پورتال");code.setInputType(129);code.setSaveEnabled(false);
    button("جفت‌سازی",()->send("exchange"));button("دریافت گفتگو و نتیجه",()->send("read"));
    threads=new Spinner(this);body.addView(threads);
    threads.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener(){
      public void onNothingSelected(AdapterView<?> a){}
      public void onItemSelected(AdapterView<?> a,View v,int p,long id){showHistory();}
    });
    history=label("");tasks=new Spinner(this);body.addView(tasks);
    text=input("متن درخواست یا عنوان تسک");text.setSaveEnabled(false);
    button("گفتگوی جدید",()->send("thread"));button("ثبت پیام",()->send("message"));
    button("توپ · ثبت تسک",()->send("task"));button("اصلاح تسک انتخابی",()->send("edit"));
    button("ساخت گزارش",()->send("report"));button("ارسال مجدد از صف",()->send("retry"));
    button("حذف مورد در صف",()->new AlertDialog.Builder(this).setMessage("فقط از گوشی حذف شود؟ ممکن است قبلاً در سرور ثبت شده باشد.").setPositiveButton("بله",(d,w)->prefs.edit().remove("pending").commit()).setNegativeButton("لغو",null).show());
    button("نمایش میان‌بر شناور",()->{
      if(Settings.canDrawOverlays(this))startForegroundService(new Intent(this,Orb.class));
      else startActivity(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,Uri.parse("package:"+getPackageName())));
    });
    button("توقف میان‌بر",()->stopService(new Intent(this,Orb.class)));
    button("قطع نشست روی گوشی",()->{
      if(prefs.contains("pending")){status.setText("ابتدا صف را بررسی کنید");return;}
      prefs.edit().clear().commit();stopService(new Intent(this,Orb.class));recreate();
    });
    if(prefs.contains("token"))send("read");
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
    URL u=new URL(base);
    if(!u.getProtocol().equals("https")||u.getHost().isEmpty()||u.getUserInfo()!=null||u.getQuery()!=null||u.getRef()!=null||!u.getPath().isEmpty())throw new IOException();
    HttpURLConnection con=(HttpURLConnection)new URL(base+"/api/v1/sara").openConnection();
    try{
      con.setConnectTimeout(6000);con.setReadTimeout(10000);con.setInstanceFollowRedirects(false);con.setUseCaches(false);
      if(pair)con.setRequestProperty("X-Sara-Pair","1");
      else con.setRequestProperty("Authorization","Bearer "+crypt(prefs.getString("token",""),false));
      if(body!=null){
        con.setRequestMethod("POST");con.setDoOutput(true);con.setRequestProperty("Content-Type","application/json");con.setRequestProperty("Idempotency-Key",key);
        try(OutputStream out=con.getOutputStream()){out.write(body.getBytes("UTF-8"));}
      }
      if(con.getResponseCode()/100!=2)throw new IllegalStateException("رد درخواست · "+con.getResponseCode());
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
  void populate(Spinner view,String field)throws Exception{
    JSONArray a=snapshot.getJSONArray(field);String[] titles=new String[a.length()];
    for(int i=0;i<titles.length;i++)titles[i]=a.getJSONObject(i).getString("title");
    view.setAdapter(new ArrayAdapter<String>(this,android.R.layout.simple_spinner_dropdown_item,titles));
    if(titles.length>0)view.setSelection(titles.length-1);
  }
  String threadId(){
    try{return selected("threads",threads).getString("id");}catch(Exception e){return "";}
  }
  void send(String action){
    boolean pair=action.equals("exchange"),read=action.equals("read"),retry=action.equals("retry");
    if(!read&&!retry&&prefs.contains("pending")){status.setText("ابتدا مورد قبلی صف را بررسی کنید");return;}
    if(pair&&prefs.contains("token")){status.setText("ابتدا نشست قبلی را قطع کنید");return;}
    String address=pair?host.getText().toString().trim().replaceAll("/+$",""):prefs.getString("host","");
    JSONObject x=new JSONObject();
    try{
      x.put("action",action);
      if(pair)x.put("code",code.getText().toString().trim());
      else if(!read&&!retry){
        if(!prefs.contains("token"))throw new Exception();
        String value=text.getText().toString().trim();
        if(!action.equals("report")&&(value.isEmpty()||value.length()>(action.equals("thread")?120:300)))throw new Exception();
        x.put("projectId",prefs.getString("project","")).put("route","local").put("text",value);
        if(!action.equals("thread"))x.put("threadId",selected("threads",threads).getString("id"));
        if(action.equals("edit")){JSONObject task=selected("tasks",tasks);x.put("taskId",task.getString("id")).put("revision",task.getLong("revision"));}
      }
    }catch(Exception e){status.setText("انتخاب پروژه، گفتگو و متن را بررسی کنید");return;}
    final String chosen=action.equals("thread")?"":threadId();
    busy=true;status.setText("در حال ارتباط…");text.setEnabled(false);
    new Thread(()->{
      String receipt="";
      try{
        if(!read){
          String key=UUID.randomUUID().toString(),body=x.toString();
          if(retry){String item=crypt(prefs.getString("pending",""),false);key=item.substring(0,36);body=item.substring(36);}
          else if(!pair&&!prefs.edit().putString("pending",crypt(key+body,true)).commit())throw new IOException();
          JSONObject r=request(address,body,key,pair);
          if(pair){
            if(!prefs.edit().putString("token",crypt(r.getString("token"),true)).putString("host",address).putString("project",r.getString("projectId")).commit())throw new IOException();
          }else{
            receipt=r.getJSONObject("receipt").getString("id");prefs.edit().remove("pending").commit();
          }
        }
        JSONObject fresh=request(address,null,null,false);
        String ack=receipt;
        runOnUiThread(()->{
          snapshot=fresh;host.setEnabled(false);code.setText("");if(!read&&!retry&&!pair)text.setText("");
          try{populate(threads,"threads");populate(tasks,"tasks");
          JSONArray list=fresh.getJSONArray("threads");
          for(int i=0;i<list.length();i++)if(chosen.equals(list.getJSONObject(i).getString("id")))threads.setSelection(i);
          showHistory();status.setText("متصل · "+fresh.getJSONArray("projects").getJSONObject(0).getString("title")+" "+ack);}
          catch(Exception e){status.setText("پاسخ ناسازگار");}
        });
      }catch(Exception e){
        String msg=!receipt.isEmpty()?"ثبت قطعی، دریافت وضعیت ناموفق":e instanceof IllegalStateException?e.getMessage():"آفلاین یا خطای دسترسی · وضعیت صف را بررسی کنید";
        runOnUiThread(()->status.setText(msg));
      }finally{runOnUiThread(()->{busy=false;text.setEnabled(true);});}
    }).start();
  }
}
