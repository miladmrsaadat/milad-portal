using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Interop;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Net.Http.Headers;
using System.Runtime.InteropServices;
using Microsoft.Win32;
using PersonalAssistant.Core;
using PersonalAssistant.Core.Character;
using PersonalAssistant.Core.Settings;
using PersonalAssistant.Companion.Controls;
using PersonalAssistant.Companion.Services;
using Forms=System.Windows.Forms;

namespace PersonalAssistant.Core.Settings { public enum DockSide { Left,Right } }
namespace PersonalAssistant.Companion {
public sealed partial class SharedWindow:Window {
    const string Endpoint="http://127.0.0.1:3970/api/v1/sara";
    static readonly string Root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"MiladPortal","Companion");
    static readonly string Session=Path.Combine(Root,"session");
    static readonly string Pending=Path.Combine(Root,"pending");
    static readonly string Layout=Path.Combine(Root,"layout");
    readonly HttpClient client=new(new HttpClientHandler{AllowAutoRedirect=false,UseProxy=false}){Timeout=TimeSpan.FromSeconds(8)};
    readonly TextBlock status=new(){TextWrapping=TextWrapping.Wrap,Margin=new Thickness(6)};
    readonly TextBox input=new(){MaxLength=300,MinHeight=42};
    readonly PasswordBox code=new(){MaxLength=20};
    readonly ComboBox threads=new(), tasks=new();
    readonly TextBlock history=new(){TextWrapping=TextWrapping.Wrap};
    readonly ProceduralCharacter face=new(){Height=145};
    readonly StackPanel body=new(){Margin=new Thickness(14)};
    readonly Forms.NotifyIcon tray=new(){Text="سارا · Milad Command",Icon=System.Drawing.SystemIcons.Application,Visible=true};
    readonly MonitorService monitors=new();
    string project="",token="";
    bool exiting,busy;
    const string Expired="نشست منقضی یا لغو شد. با همان پروژه دوباره جفت شوید و پیش از تلاش مجدد، تاریخچه را بررسی کنید.";
    void Invalidate(){
        StopDictation();
        token=project="";snapshot=null;threads.Items.Clear();tasks.Items.Clear();history.Text="";
        File.Delete(Session);
    }
    static string[] ReadPending()=>JsonSerializer.Deserialize<string[]>(DpapiProtector.UnprotectString(File.ReadAllText(Pending)))!;
    static bool HasExpired(JsonNode data)=>data["expires"]?.GetValue<long>() is long end&&end<=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    long expires;
    [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr h,int id,uint mods,uint key);
    [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr h,int id);
    [STAThread] public static void Main(){
        using var single=new Mutex(true,@"Local\MiladPortalCompanion",out bool first);
        using var signal=new EventWaitHandle(false,EventResetMode.AutoReset,@"Local\MiladPortalShow");
        if(!first){signal.Set();return;}
        Directory.CreateDirectory(Root);
        RenderOptions.ProcessRenderMode=System.Windows.Interop.RenderMode.SoftwareOnly;
        var app=new Application();
        var window=new SharedWindow();
        var listener=ThreadPool.RegisterWaitForSingleObject(signal,(_,_)=>window.Dispatcher.BeginInvoke(window.Restore),null,-1,false);
        app.Run(window);listener.Unregister(null);
    }
    void Restore(){Show();WindowState=WindowState.Normal;Place();Activate();}
    void Place(){
        double? x=null,y=null;
        try{var a=JsonSerializer.Deserialize<double[]>(File.ReadAllText(Layout))!;x=a[0];y=a[1];Width=a[2];Height=a[3];}catch{}
        var r=WindowPlacementPlanner.Plan(monitors.GetWorkAreas(),Width,Height,DockSide.Right,x,y);
        Left=r.Left;Top=r.Top;Height=r.Height;Width=r.Width;
    }
    void Screens(object? sender,EventArgs e)=>Dispatcher.BeginInvoke(Place);
    void Add(string label,Func<Task> action){
        var b=new Button{Content=label,Height=35,Margin=new Thickness(2),Background=new SolidColorBrush(Color.FromRgb(22,70,79)),Foreground=Brushes.White};
        b.Click+=async(_,_)=>await Run(action);body.Children.Add(b);
    }
    async Task Run(Func<Task> action){
        if(busy)return;busy=true;body.IsEnabled=false;
        try{await action();}
        catch(Exception e){status.Text=e is InvalidOperationException?e.Message:"آفلاین یا دریافت ناموفق · صف را بررسی کنید";face.State=CharacterState.Offline;}
        finally{body.IsEnabled=true;busy=false;}
    }
    public SharedWindow(){
        Title="سارا · Milad Command | RC3";Width=390;Height=730;MinWidth=285;MinHeight=240;Topmost=true;
        FlowDirection=FlowDirection.RightToLeft;
        Background=new SolidColorBrush(Color.FromRgb(6,24,37));Foreground=Brushes.White;FontSize=15;
        BuildDictationPanel();
        var dir=Path.Combine(AppContext.BaseDirectory,"Character");
        var path=Path.Combine(dir,"manifest.json");
        if(File.Exists(path)&&CharacterManifestValidator.TryLoad(File.ReadAllText(path),out _) is {} manifest)face.ApplyPack(manifest,dir);
        body.Children.Add(face);body.Children.Add(status);
        body.Children.Add(new TextBlock{Text="کد جفت‌سازی از میز سارا"});body.Children.Add(code);
        Add("اتصال به پروژه",Pair);Add("دریافت گفتگو و نتیجه",Refresh);
        body.Children.Add(threads);threads.SelectionChanged+=(_,_)=>Display();
        body.Children.Add(history);body.Children.Add(tasks);body.Children.Add(input);
        Add("گفتگوی تازه",()=>Send("thread"));Add("ثبت پیام",()=>Send("message"));
        Add("توپ · ثبت تسک",()=>Send("task"));Add("ویرایش عنوان تسک انتخابی",()=>Send("edit"));
        Add("تهیه گزارش",()=>Send("report"));Add("تلاش دوباره برای مورد در صف",Retry);
        Add("حذف از صف محلی",()=>{if(MessageBox.Show("ممکن است درخواست قبلاً ثبت شده باشد. حذف از صف؟","سارا",MessageBoxButton.YesNo)==MessageBoxResult.Yes)File.Delete(Pending);return Task.CompletedTask;});
        Add("قطع نشست محلی",()=>{if(File.Exists(Pending))throw new InvalidOperationException("ابتدا مورد صف را بررسی کنید.");Invalidate();code.Clear();input.Text="";status.Text="برای ابطال کامل از پورتال استفاده کنید.";return Task.CompletedTask;});
        tray.DoubleClick+=(_,_)=>Restore();
        var menu=new Forms.ContextMenuStrip();
        menu.Items.Add("نمایش",null,(_,_)=>Restore());
        menu.Items.Add("خروج",null,(_,_)=>{exiting=true;Close();});
        tray.ContextMenuStrip=menu;
        Closing+=(_,e)=>{StopDictation();File.WriteAllText(Layout,JsonSerializer.Serialize(new[]{Left,Top,Width,Height}));if(!exiting||voiceSession!=null){e.Cancel=true;Hide();}};
        Closed+=(_,_)=>{tray.Dispose();client.Dispose();SystemEvents.DisplaySettingsChanged-=Screens;};
        SystemEvents.DisplaySettingsChanged+=Screens;
        SourceInitialized+=(_,_)=>{
            var handle=new WindowInteropHelper(this).Handle;
            HwndSource.FromHwnd(handle)?.AddHook(HotKey);
            if(!RegisterHotKey(handle,17,3,0x53))status.Text="میان‌بر در دسترس نیست. از آیکون کنار ساعت استفاده کنید.";
            Closed+=(_,_)=>UnregisterHotKey(handle,17);
        };
        Loaded+=async(_,_)=>{Place();if(File.Exists(Session))await Run(async()=>{Open(File.ReadAllText(Session));await Refresh();});};
    }
    IntPtr HotKey(IntPtr h,int m,IntPtr w,IntPtr l,ref bool handled){if(m==0x0312)Restore();if(m==0x0219&&w.ToInt64() is 0x8004 or 0x0007)StopDictation();return IntPtr.Zero;}
    void Open(string cipher){
        var data=JsonNode.Parse(DpapiProtector.UnprotectString(cipher))!;
        if(HasExpired(data)){Invalidate();throw new InvalidOperationException(Expired);}
        expires=data["expires"]!.GetValue<long>();
        token=(string)data["token"]!;project=(string)data["projectId"]!;
    }
    void CheckSession(){
        if(token=="")throw new InvalidOperationException("ابتدا به پروژه متصل شوید.");
        if(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()>=expires){
            Invalidate();throw new InvalidOperationException(Expired);
        }
    }
    async Task<JsonNode> Request(string? json=null,string? key=null,bool pair=false){
        if(!pair)CheckSession();
        using var req=new HttpRequestMessage(json==null?HttpMethod.Get:HttpMethod.Post,Endpoint);
        if(pair)req.Headers.Add("X-Sara-Pair","1");else req.Headers.Authorization=new AuthenticationHeaderValue("Bearer",token);
        if(key!=null)req.Headers.Add("Idempotency-Key",key);
        if(json!=null)req.Content=new StringContent(json,Encoding.UTF8,"application/json");
        using var response=await client.SendAsync(req);
        if(!pair&&response.StatusCode is System.Net.HttpStatusCode.Unauthorized or System.Net.HttpStatusCode.Forbidden){
            Invalidate();throw new InvalidOperationException(Expired);
        }
        if(response.StatusCode==System.Net.HttpStatusCode.Conflict&&json!=null&&JsonNode.Parse(json)?["action"]?.ToString()=="voiceStart")
            throw new InvalidOperationException("گفتگو در دستگاه دیگری در حال استفاده از صداست. ابتدا آن را متوقف کنید.");
        if(response.StatusCode==System.Net.HttpStatusCode.Conflict)
            throw new InvalidOperationException("تعارض نسخه یا شناسهٔ ارسال. گفتگو را تازه کنید و پیش از حذف درخواست محلی، نتیجه را بررسی کنید.");
        if(!response.IsSuccessStatusCode)throw new InvalidOperationException("درخواست رد شد · "+(int)response.StatusCode);
        return JsonNode.Parse(await response.Content.ReadAsStringAsync())!;
    }
    async Task Pair(){
        if(token!="")throw new InvalidOperationException("ابتدا صف و نشست قبلی را بررسی کنید.");
        var data=await Request(JsonSerializer.Serialize(new{action="exchange",code=code.Password.Trim()}),null,true);
        code.Clear();
        if(File.Exists(Pending)&&ReadPending()[2]!=data["projectId"]?.ToString())
            throw new InvalidOperationException("پروژه متفاوت است. مجوز تازه را در پورتال باطل و کد پروژهٔ قبلی را دریافت کنید.");
        var cipher=DpapiProtector.ProtectString(data.ToJsonString());File.WriteAllText(Session+".tmp",cipher);File.Move(Session+".tmp",Session,true);Open(cipher);await Refresh();
        if(File.Exists(Pending))status.Text+=" · درخواست قبلی در صف است. پروژه و تاریخچه را بررسی کنید.";
    }
    JsonNode? snapshot;
    string? Selected=>((threads.SelectedItem as ComboBoxItem)?.Tag as JsonNode)?["id"]?.ToString();
    void Display(){
        var tid=Selected;
        if(snapshot==null||tid==null){history.Text="";return;}
        var lines=snapshot["messages"]!.AsArray().Where(m=>m!["threadId"]!.ToString()==tid).TakeLast(6).Select(m=>m!["text"]!.ToString());
        var jobs=snapshot["jobs"]!.AsArray().Where(j=>j!["threadId"]!.ToString()==tid).TakeLast(3);
        history.Text=string.Join("\n",lines.Concat(jobs.Select(j=>j!["status"]+" · "+snapshot["files"]!.AsArray().FirstOrDefault(f=>f!["operationId"]!.ToString()==j["id"]!.ToString())?["body"])));
    }
    Task Refresh()=>Refresh(null);
    async Task Refresh(string? newThread){
        var tid=newThread??Selected;
        var taskId=((tasks.SelectedItem as ComboBoxItem)?.Tag as JsonNode)?["id"]?.ToString();
        snapshot=await Request();
        foreach(var pair in new[]{(threads,"threads"),(tasks,"tasks")}){
            pair.Item1.Items.Clear();
            foreach(var x in snapshot[pair.Item2]!.AsArray()){
                var item=new ComboBoxItem{Tag=x,Content=x!["title"]!.ToString()};
                pair.Item1.Items.Add(item);
                if(x["id"]!.ToString()==(pair.Item1==threads?tid:taskId))pair.Item1.SelectedItem=item;
            }
        }
        if(threads.SelectedIndex<0)threads.SelectedIndex=threads.Items.Count-1;
        status.Text="متصل · "+snapshot["projects"]![0]!["title"]+" · "+snapshot["receipts"]!.AsArray().Count+" رسید";
        face.State=CharacterState.Idle;Display();
    }
    async Task Send(string action){
        if(File.Exists(Pending))throw new InvalidOperationException("مورد قبلی در صف است");
        CheckSession();
        if(action!="thread"&&Selected==null||action!="report"&&input.Text.Trim()=="")throw new InvalidOperationException("اتصال، گفتگو و متن را بررسی کنید.");
        var t=(tasks.SelectedItem as ComboBoxItem)?.Tag as JsonNode;
        if(action=="edit"&&t==null)throw new InvalidOperationException("تسک را انتخاب کنید");
        if(action=="thread"&&input.Text.Trim().Length>120)throw new InvalidOperationException("عنوان گفتگو حداکثر ۱۲۰ نویسه است.");
        var payload=new JsonObject{{"action",action},{"projectId",project},{"route","local"}};
        if(action!="thread")payload["threadId"]=Selected;
        if(action!="report")payload["text"]=input.Text;
        if(action=="edit"){
            payload["taskId"]=t!["id"]!.ToString();
            payload["revision"]=t["revision"]!.GetValue<long>();
        }
        var body=payload.ToJsonString();
        var item=JsonSerializer.Serialize(new[]{Guid.NewGuid().ToString(),body,project});
        File.WriteAllText(Pending+".tmp",DpapiProtector.ProtectString(item));File.Move(Pending+".tmp",Pending);
        await Retry(true);
    }
    Task Retry()=>Retry(false);
    async Task Retry(bool firstAttempt){
        if(!File.Exists(Pending))return;
        CheckSession();var item=ReadPending();
        if(item[2]!=project)throw new InvalidOperationException("پروژه متفاوت است");
        JsonNode response;
        try{response=await Request(item[1],item[0]);}
        catch(HttpRequestException){throw new InvalidOperationException("رسید نامشخص · درخواست در صف است");}
        catch(TaskCanceledException){throw new InvalidOperationException("مهلت گذشت · همان مورد صف را دوباره بفرستید");}
        var receipt=response["receipt"]!["id"]!.ToString();
        var sent=JsonNode.Parse(item[1])!;
        if(firstAttempt&&sent["action"]?.ToString()!="report"&&sent["text"]?.ToString()==input.Text)input.Text="";
        try{File.Delete(Pending);}
        catch{status.Text="ثبت قطعی، پاک‌سازی صف ناموفق · "+receipt;return;}
        try{await Refresh((response["threadId"]??sent["threadId"])?.ToString());status.Text="رسید · "+receipt;}
        catch{status.Text="ثبت قطعی، تازه‌سازی ناموفق · "+receipt;}
    }
}
}
