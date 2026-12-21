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
public sealed class SharedWindow:Window {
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
        Title="سارا · Milad Command | RC";Width=390;Height=730;MinWidth=285;MinHeight=240;Topmost=true;
        FlowDirection=FlowDirection.RightToLeft;
        Background=new SolidColorBrush(Color.FromRgb(6,24,37));Foreground=Brushes.White;FontSize=15;
        Content=new ScrollViewer{Content=body,VerticalScrollBarVisibility=ScrollBarVisibility.Auto};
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
        Add("قطع نشست محلی",()=>{if(File.Exists(Pending))throw new InvalidOperationException("ابتدا مورد صف را بررسی کنید.");File.Delete(Session);token=project="";snapshot=null;threads.Items.Clear();tasks.Items.Clear();history.Text=input.Text="";status.Text="برای ابطال کامل از پورتال استفاده کنید.";return Task.CompletedTask;});
        tray.DoubleClick+=(_,_)=>Restore();
        var menu=new Forms.ContextMenuStrip();
        menu.Items.Add("نمایش",null,(_,_)=>Restore());
        menu.Items.Add("خروج",null,(_,_)=>{exiting=true;Close();});
        tray.ContextMenuStrip=menu;
        Closing+=(_,e)=>{File.WriteAllText(Layout,JsonSerializer.Serialize(new[]{Left,Top,Width,Height}));if(!exiting){e.Cancel=true;Hide();}};
        Closed+=(_,_)=>{tray.Dispose();client.Dispose();SystemEvents.DisplaySettingsChanged-=Screens;};
        SystemEvents.DisplaySettingsChanged+=Screens;
        SourceInitialized+=(_,_)=>{
            var handle=new WindowInteropHelper(this).Handle;
            HwndSource.FromHwnd(handle)?.AddHook(HotKey);
            RegisterHotKey(handle,17,3,0x53);
            Closed+=(_,_)=>UnregisterHotKey(handle,17);
        };
        Loaded+=async(_,_)=>{Place();if(File.Exists(Session))await Run(async()=>{Open(File.ReadAllText(Session));await Refresh();});};
    }
    IntPtr HotKey(IntPtr h,int m,IntPtr w,IntPtr l,ref bool handled){if(m==0x0312)Restore();return IntPtr.Zero;}
    void Open(string cipher){
        var data=JsonNode.Parse(DpapiProtector.UnprotectString(cipher))!;
        token=(string)data["token"]!;project=(string)data["projectId"]!;
    }
    async Task<JsonNode> Request(string? json=null,string? key=null,bool pair=false){
        using var req=new HttpRequestMessage(json==null?HttpMethod.Get:HttpMethod.Post,Endpoint);
        if(pair)req.Headers.Add("X-Sara-Pair","1");else req.Headers.Authorization=new AuthenticationHeaderValue("Bearer",token);
        if(key!=null)req.Headers.Add("Idempotency-Key",key);
        if(json!=null)req.Content=new StringContent(json,Encoding.UTF8,"application/json");
        using var response=await client.SendAsync(req);
        if(!response.IsSuccessStatusCode)throw new InvalidOperationException("درخواست رد شد · "+(int)response.StatusCode);
        return JsonNode.Parse(await response.Content.ReadAsStringAsync())!;
    }
    async Task Pair(){
        if(token!=""||File.Exists(Pending))throw new InvalidOperationException("ابتدا صف و نشست قبلی را بررسی کنید.");
        var data=await Request(JsonSerializer.Serialize(new{action="exchange",code=code.Password.Trim()}),null,true);
        code.Clear();var cipher=DpapiProtector.ProtectString(data.ToJsonString());File.WriteAllText(Session,cipher);Open(cipher);await Refresh();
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
        var tid=newThread??Selected;snapshot=await Request();
        foreach(var pair in new[]{(threads,"threads"),(tasks,"tasks")}){
            pair.Item1.Items.Clear();
            foreach(var x in snapshot[pair.Item2]!.AsArray()){
                var item=new ComboBoxItem{Tag=x,Content=x!["title"]!.ToString()};
                pair.Item1.Items.Add(item);if(pair.Item1==threads&&x["id"]!.ToString()==tid)threads.SelectedItem=item;
            }
        }
        if(threads.SelectedIndex<0)threads.SelectedIndex=threads.Items.Count-1;
        status.Text="متصل · "+snapshot["projects"]![0]!["title"]+" · "+snapshot["receipts"]!.AsArray().Count+" رسید";
        face.State=CharacterState.Idle;Display();
    }
    async Task Send(string action){
        if(File.Exists(Pending))throw new InvalidOperationException("مورد قبلی در صف است");
        if(token==""||action!="thread"&&Selected==null||action!="report"&&input.Text.Trim()=="")throw new InvalidOperationException("اتصال، گفتگو و متن را بررسی کنید.");
        var t=(tasks.SelectedItem as ComboBoxItem)?.Tag as JsonNode;
        if(action=="edit"&&t==null)throw new InvalidOperationException("تسک را انتخاب کنید");
        var body=JsonSerializer.Serialize(new{action,projectId=project,threadId=Selected,route="local",text=input.Text,taskId=t?["id"],revision=t?["revision"]});
        var item=JsonSerializer.Serialize(new[]{Guid.NewGuid().ToString(),body,project});
        File.WriteAllText(Pending+".tmp",DpapiProtector.ProtectString(item));File.Move(Pending+".tmp",Pending);
        await Retry();
    }
    async Task Retry(){
        if(!File.Exists(Pending))return;
        var item=JsonSerializer.Deserialize<string[]>(DpapiProtector.UnprotectString(File.ReadAllText(Pending)))!;
        if(item[2]!=project)throw new InvalidOperationException("پروژه متفاوت است");
        JsonNode response;
        try{response=await Request(item[1],item[0]);}
        catch(HttpRequestException){throw new InvalidOperationException("رسید نامشخص · درخواست در صف است");}
        catch(TaskCanceledException){throw new InvalidOperationException("مهلت گذشت · همان مورد صف را دوباره بفرستید");}
        var receipt=response["receipt"]!["id"]!.ToString();
        File.Delete(Pending);input.Text="";
        try{await Refresh(response["threadId"]?.ToString());status.Text="رسید · "+receipt;}
        catch{status.Text="ثبت قطعی، تازه‌سازی ناموفق · "+receipt;}
    }
}
}
