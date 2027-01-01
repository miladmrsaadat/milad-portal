using System;
using System.Diagnostics;
using System.IO;
using System.Drawing;
using System.Windows.Forms;
using System.Net.Http;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Win32;

sealed class HostWindow : Form
{
    const string Url="http://127.0.0.1:3970/";
    const string RunKey=@"Software\Microsoft\Windows\CurrentVersion\Run";
    readonly string root=Path.GetFullPath(Path.Combine(AppContext.BaseDirectory,".."));
    readonly HttpClient http=new(new HttpClientHandler {UseProxy=false,AllowAutoRedirect=false}){Timeout=TimeSpan.FromSeconds(2)};
    readonly System.Windows.Forms.Timer timer=new(){Interval=3500};
    readonly TextBox key=new(){ReadOnly=true,UseSystemPasswordChar=true,RightToLeft=RightToLeft.No};
    readonly Label health=new(){Text="در حال راه‌اندازی سرویس محلی",TextAlign=ContentAlignment.MiddleCenter};
    readonly FlowLayoutPanel stack=new(){Dock=DockStyle.Fill,AutoScroll=true,WrapContents=false,FlowDirection=FlowDirection.TopDown,Padding=new Padding(15)};
    Process? node,bridge;
    readonly Button phone=new(){Text="اتصال خصوصی گوشی",FlatStyle=FlatStyle.Flat,BackColor=Color.FromArgb(16,65,74)};
    readonly TextBox address=new(){ReadOnly=true,RightToLeft=RightToLeft.No,TextAlign=HorizontalAlignment.Center,Text="Tailscale · خاموش"};
    void CloseBridge(){
        var child=bridge;bridge=null;
        phone.Text="اتصال خصوصی گوشی";
        address.Text="Tailscale · خاموش";
        if(child==null)return;
        try{
            child.StandardInput.Close();
            if(!child.WaitForExit(1200))child.Kill(true);
        }catch{address.Text="توقف را در وضعیت Tailscale بررسی کنید";}
        finally{child.Dispose();}
    }
    void ToggleBridge(){
        if(bridge!=null){CloseBridge();return;}
        if(!Running||!listening||key.Text.Length==0){address.Text="ابتدا میزبان را فعال کنید";return;}
        if(MessageBox.Show("ارتباط خصوصی سارا برای دستگاه‌های همین حساب روی پورت ۸۴۴۳ فعال شود؟ نام دستگاه ممکن است در فهرست عمومی گواهی HTTPS ثبت شود. راهنما در Windows/README-FA.md است.",
            "Tailscale Serve",MessageBoxButtons.YesNo,MessageBoxIcon.Information,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)return;
        if(!Running||stopping)return;
        var info=new ProcessStartInfo(Path.Combine(root,"node.exe"),"Windows/phone.cjs"){
            WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,
            RedirectStandardOutput=true,RedirectStandardError=true};
        info.Environment.Clear();
        foreach(var name in new[]{"SystemRoot","TEMP","TMP","USERPROFILE","LOCALAPPDATA","WINDIR","ProgramData"})
            info.Environment[name]=Environment.GetEnvironmentVariable(name);
        try{
            var child=new Process{StartInfo=info};
            bridge=child;
            phone.Text="قطع اتصال خصوصی گوشی";address.Text="در حال بررسی Tailscale…";
            child.OutputDataReceived+=(_,e)=>{
                if(IsDisposed||Disposing||!IsHandleCreated)return;
                try{BeginInvoke(new Action(()=>{
                    if(bridge!=child)return;
                    if(e.Data!=null&&System.Text.RegularExpressions.Regex.IsMatch(e.Data,@"^https://[a-z0-9-]+\.[a-z0-9-]+\.ts\.net:8443$")){
                        address.Text=e.Data;return;
                    }
                    CloseBridge();
                    address.Text=e.Data switch{
                        "cli"=>"نصب Tailscale و ورود را بررسی کنید",
                        "identity"=>"حساب شخصی و MagicDNS را بررسی کنید",
                        "busy"=>"پورت رزرو شده یا Funnel فعال است",
                        "relay"=>"ارتباط محلی آماده نشد",
                        _=>"مجوز Serve و HTTPS را بررسی کنید"};
                }));}catch(InvalidOperationException){}
            };
            child.Start();child.BeginOutputReadLine();child.BeginErrorReadLine();
        }catch{CloseBridge();address.Text="فایل پل و مجوز اجرا را بررسی کنید";}
    }
    bool checking,stopping,closing,listening;
    [STAThread] static void Main(){
        using var singleton=new Mutex(true,@"Local\MiladPrivateHost",out bool first);
        if(!first){MessageBox.Show("پنجره میزبان از قبل باز است.");return;}
        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
        Application.EnableVisualStyles();
        Application.Run(new HostWindow());
    }
    void Add(Control c){c.Size=new Size(390,38);stack.Controls.Add(c);}
    Button ButtonFor(string text,Action act){
        var b=new Button{Text=text,FlatStyle=FlatStyle.Flat,BackColor=Color.FromArgb(16,65,74)};
        b.Click+=(_,_)=>{try{act();}catch{health.Text="اجرا نشد، مسیر و مجوز را بررسی کنید";}};
        Add(b);return b;
    }
    void Startup(string name,string path,string title){
        var check=new CheckBox{Text=title};
        using(var run=Registry.CurrentUser.OpenSubKey(RunKey))check.Checked=run?.GetValue(name) as string=="\""+path+"\"";
        check.Click+=(_,_)=>{
            try{using var run=Registry.CurrentUser.CreateSubKey(RunKey);
                if(check.Checked)run.SetValue(name,"\""+path+"\"");else run.DeleteValue(name,false);}
            catch{check.Checked=!check.Checked;health.Text="تغییر شروع خودکار مجاز نیست";}
        };Add(check);
    }
    public HostWindow(){
        var stamp=typeof(HostWindow).Assembly.GetName().Version!.ToString();
        var info=System.Reflection.CustomAttributeExtensions.GetCustomAttribute<System.Reflection.AssemblyInformationalVersionAttribute>(typeof(HostWindow).Assembly);
        if(info!=null)stamp=info.InformationalVersion;
        Text="MILAD AI TEAM · "+stamp.Substring(0,Math.Min(24,stamp.Length));Font=new Font("Segoe UI",11);ClientSize=new Size(470,Math.Min(710,Screen.PrimaryScreen!.WorkingArea.Height-60));
        RightToLeft=RightToLeft.Yes;BackColor=Color.FromArgb(5,24,36);ForeColor=Color.White;
        Controls.Add(stack);Add(health);
        var tray=new NotifyIcon{Icon=SystemIcons.Application,Text="MILAD AI TEAM",Visible=true};
        tray.DoubleClick+=(_,_)=>{Show();WindowState=FormWindowState.Normal;Activate();};
        Resize+=(_,_)=>{if(WindowState==FormWindowState.Minimized){key.UseSystemPasswordChar=true;Hide();}};
        FormClosed+=(_,_)=>tray.Dispose();
        Add(new Label{Text="کلید مالک این اجرا · فقط برای ورود در همین رایانه"});
        Add(key);
        ButtonFor("نمایش یا پنهان کردن کلید",()=>key.UseSystemPasswordChar=!key.UseSystemPasswordChar);
        ButtonFor("کپی کلید برای ورود · پاک‌سازی پس از ۳۰ ثانیه",CopyKey);
        ButtonFor("خانه پورتال",()=>Open(Url));
        ButtonFor("کامند پس از ورود",()=>Open(Url+"command/index.html"));
        var companion=Path.Combine(root,"Start-Sara.cmd");
        ButtonFor("گجت سارا و ثبت سریع",()=>Open(companion));
        Add(phone);Add(address);
        phone.Click+=(_,_)=>ToggleBridge();
        FormClosed+=(_,_)=>CloseBridge();
        ButtonFor("شروع میزبان",Launch);
        ButtonFor("توقف میزبان",async()=>await Stop());
        Startup("MiladPortalHost",Path.Combine(root,"Start-MILAD.cmd"),"شروع میزبان هنگام ورود به ویندوز");
        Startup("MiladPortalCompanion",companion,"شروع گجت هنگام ورود به ویندوز");
        Add(new TextBox{ReadOnly=true,Text=stamp,RightToLeft=RightToLeft.No});
        Shown+=(_,_)=>{Launch();timer.Start();};
        timer.Tick+=async(_,_)=>await Check();
        FormClosing+=async(_,e)=>{if(closing||!Running)return;e.Cancel=true;if(stopping)return;
            if(MessageBox.Show("سرویس متوقف و همراه‌ها آفلاین شوند؟","MILAD",MessageBoxButtons.YesNo)!=DialogResult.Yes)return;
            await Stop();if(!Running){closing=true;Close();}};
    }
    async void CopyKey(){
        if(!Running||key.Text.Length==0)return;
        var temp=key.Text;
        try{
            var data=new DataObject();
            data.SetText(temp);
            data.SetData("ExcludeClipboardContentFromMonitorProcessing",new MemoryStream(new byte[4]));
            Clipboard.SetDataObject(data,true);
            await Task.Delay(30000);
            if(Clipboard.GetText()==temp)Clipboard.Clear();
        }catch{health.Text="وضعیت کلیپ‌بورد را بررسی کنید";}
    }
    bool Running=>node is {HasExited:false};
    void Open(string dest){
        if(dest.StartsWith(Url)&&(!Running||key.Text.Length==0)){health.Text="ابتدا میزبان را راه‌اندازی کنید";return;}
        Process.Start(new ProcessStartInfo(dest){UseShellExecute=true});
    }
    string secret="";
    void Launch(){
        if(Running||stopping)return;
        if(bridge!=null)CloseBridge();
        key.Clear();key.UseSystemPasswordChar=true;listening=false;
        var info=new ProcessStartInfo(Path.Combine(root,"node.exe"),"server/index.js"){
            WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,
            RedirectStandardOutput=true,RedirectStandardError=true};
        var env=info.Environment;
        env.Clear();
        foreach(var name in new[]{"SystemRoot","TEMP","TMP","USERPROFILE","LOCALAPPDATA","WINDIR"})env[name]=Environment.GetEnvironmentVariable(name);
        env["PATH"]=Path.Combine(root,"Tools")+";"+Environment.SystemDirectory;
        env["MILAD_RUNTIME_DIR"]=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"MiladPortal","Data");
        env["HOST"]="127.0.0.1";env["PORT"]="3970";env["NODE_ENV"]="production";env["MILAD_V7_MODE"]="private";
        // Explicit read-only provider credentials from the host account.
        foreach (var name in new[] {"MILAD_TOOP_GOOGLE_TASKS_READ_TOKEN", "MILAD_TOOP_GOOGLE_DRIVE_READ_TOKEN",
            "MILAD_TOOP_YOUTUBE_READ_TOKEN", "MILAD_TOOP_GITHUB_READ_TOKEN"})
        {
            var value = Environment.GetEnvironmentVariable(name);
            if (!string.IsNullOrWhiteSpace(value)) env[name] = value;
        }
        env["MILAD_MANAGED"]="1";env["MILAD_LOOPBACK_ONLY"]="1";env["MILAD_NEWS_SCHEDULE"]="reviewed-files";
        secret=Convert.ToHexString(RandomNumberGenerator.GetBytes(24));env["MILAD_OWNER_TOKEN"]=secret;
        try{
            node?.Dispose();node=new Process{StartInfo=info,EnableRaisingEvents=true};
            node.Exited+=(s,_)=>{
                try{BeginInvoke(new Action(()=>{
                    if(ReferenceEquals(node,s)&&bridge!=null)CloseBridge();
                }));}catch(InvalidOperationException){}
            };
            node.OutputDataReceived+=(s,e)=>{if(e.Data?.Contains("listening at "+Url.TrimEnd('/'))==true)
                BeginInvoke(new Action(async()=>{if(ReferenceEquals(node,s)){listening=true;await Check();}}));};
            node.Start();node.BeginOutputReadLine();node.BeginErrorReadLine();
        }catch{node=null;health.Text="راه‌اندازی ناموفق، بسته را کامل استخراج کنید";}
    }
    async Task Check(){
        if(stopping||checking)return;
        var child=node;
        if(!Running){if(bridge!=null)CloseBridge();key.Clear();health.Text=node==null?"میزبان خاموش است":"میزبان متوقف شد، پورت ۳۹۷۰ را بررسی کنید";return;}
        if(!listening)return;
        checking=true;
        try{
            var body=await http.GetStringAsync(Url+"api/v1/health");
            if(child==node&&Running&&!stopping&&body.Contains("\"ok\":true")){
                if(key.Text!=secret)key.Text=secret;health.Text="میزبان فعال است · 127.0.0.1:3970";}
        }catch{key.Clear();health.Text="پاسخ سلامت دریافت نشد";}
        finally{checking=false;}
    }
    async Task Stop(){
        if(!Running||stopping)return;
        stopping=true;CloseBridge();
        try{
            key.Clear();secret="";node!.StandardInput.WriteLine("stop");node.StandardInput.Close();
            using var timeout=new CancellationTokenSource(12000);await node.WaitForExitAsync(timeout.Token);
            node.Dispose();node=null;health.Text="سرویس متوقف شد";
        }catch{health.Text="توقف کامل تأیید نشد";}
        finally{stopping=false;}
    }
}
