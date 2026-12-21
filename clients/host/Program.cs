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
    Process? node;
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
        Text="MILAD AI TEAM · RC 1";Font=new Font("Segoe UI",11);ClientSize=new Size(455,590);
        RightToLeft=RightToLeft.Yes;BackColor=Color.FromArgb(5,24,36);ForeColor=Color.White;
        Controls.Add(stack);Add(health);
        Add(new Label{Text="کلید مالک این اجرا · فقط برای ورود در همین رایانه"});
        Add(key);
        ButtonFor("نمایش یا پنهان کردن کلید",()=>key.UseSystemPasswordChar=!key.UseSystemPasswordChar);
        ButtonFor("کپی کلید برای ورود · پاک‌سازی پس از ۳۰ ثانیه",CopyKey);
        ButtonFor("خانه پورتال",()=>Open(Url));
        ButtonFor("کامند پس از ورود",()=>Open(Url+"command/index.html"));
        var companion=Path.Combine(AppContext.BaseDirectory,"MiladCompanion.exe");
        ButtonFor("گجت سارا و ثبت سریع",()=>Open(companion));
        ButtonFor("شروع میزبان",Launch);
        ButtonFor("توقف میزبان",async()=>await Stop());
        Startup("MiladPortalHost",Application.ExecutablePath,"شروع میزبان هنگام ورود به ویندوز");
        Startup("MiladPortalCompanion",companion,"شروع گجت هنگام ورود به ویندوز");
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
        env["MILAD_MANAGED"]="1";env["MILAD_LOOPBACK_ONLY"]="1";env["MILAD_NEWS_SCHEDULE"]="reviewed-files";
        secret=Convert.ToHexString(RandomNumberGenerator.GetBytes(24));env["MILAD_OWNER_TOKEN"]=secret;
        try{
            node?.Dispose();node=new Process{StartInfo=info};
            node.OutputDataReceived+=(s,e)=>{if(e.Data?.Contains("listening at "+Url.TrimEnd('/'))==true)
                BeginInvoke(new Action(async()=>{if(ReferenceEquals(node,s)){listening=true;await Check();}}));};
            node.Start();node.BeginOutputReadLine();node.BeginErrorReadLine();
        }catch{node=null;health.Text="راه‌اندازی ناموفق، بسته را کامل استخراج کنید";}
    }
    async Task Check(){
        if(stopping||checking)return;
        var child=node;
        if(!Running){key.Clear();health.Text=node==null?"میزبان خاموش است":"میزبان متوقف شد، پورت ۳۹۷۰ را بررسی کنید";return;}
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
        stopping=true;
        try{
            key.Clear();secret="";node!.StandardInput.WriteLine("stop");node.StandardInput.Close();
            using var timeout=new CancellationTokenSource(12000);await node.WaitForExitAsync(timeout.Token);
            node.Dispose();node=null;health.Text="سرویس متوقف شد";
        }catch{health.Text="توقف کامل تأیید نشد";}
        finally{stopping=false;}
    }
}
