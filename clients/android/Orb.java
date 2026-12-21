package ir.milad.portal.companion;
import android.app.*;
import android.content.*;
import android.graphics.*;
import android.os.*;
import android.view.*;
import android.widget.*;
import android.provider.Settings;
public class Orb extends Service {
 WindowManager wm;Button ball;
 public IBinder onBind(Intent intent){return null;}
 public void onCreate(){
  super.onCreate();
  Intent launch=new Intent(this,Sara.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
  NotificationManager nm=getSystemService(NotificationManager.class);
  nm.createNotificationChannel(new NotificationChannel("sara","سارا",NotificationManager.IMPORTANCE_LOW));
  startForeground(14,new Notification.Builder(this,"sara").setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle("سارا · میان‌بر فعال").setContentIntent(PendingIntent.getActivity(this,0,launch,PendingIntent.FLAG_IMMUTABLE)).build());
  if(!Settings.canDrawOverlays(this)){stopSelf();return;}
  wm=getSystemService(WindowManager.class);ball=new Button(this);
  ball.setText("سارا");ball.setTextColor(Color.WHITE);
  android.graphics.drawable.GradientDrawable bg=new android.graphics.drawable.GradientDrawable();
  bg.setColor(0xff103c49);bg.setShape(1);bg.setStroke(4,0xff66ffca);ball.setBackground(bg);
  int size=(int)(68*getResources().getDisplayMetrics().density);
  WindowManager.LayoutParams p=new WindowManager.LayoutParams(size,size,WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,PixelFormat.TRANSLUCENT);
  p.gravity=Gravity.LEFT|Gravity.TOP;p.y=250;
  ball.setOnClickListener(v->startActivity(launch));
  ball.setOnTouchListener(new View.OnTouchListener(){
   float x,y;int l,t;
   public boolean onTouch(View v,MotionEvent e){
    if(e.getAction()==0){x=e.getRawX();y=e.getRawY();l=p.x;t=p.y;}
    if(e.getAction()==2){android.util.DisplayMetrics screen=getResources().getDisplayMetrics();
      p.x=Math.min(Math.max(0,screen.widthPixels-size),Math.max(0,l+(int)(e.getRawX()-x)));
      p.y=Math.min(Math.max(0,screen.heightPixels-size),Math.max(0,t+(int)(e.getRawY()-y)));
      try{wm.updateViewLayout(ball,p);}catch(RuntimeException ex){stopSelf();}}
    if(e.getAction()==1&&Math.hypot(x-e.getRawX(),y-e.getRawY())<16)v.performClick();
    return true;
   }
  });
  try{wm.addView(ball,p);}catch(RuntimeException ex){stopSelf();}
 }
 public int onStartCommand(Intent i,int flags,int id){return START_NOT_STICKY;}
 public void onDestroy(){if(ball!=null&&ball.isAttachedToWindow())wm.removeView(ball);super.onDestroy();}
}
