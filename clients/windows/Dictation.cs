using System.Diagnostics;
using System.Speech.Recognition;
using System.Text.Json;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Threading;
using Microsoft.Win32;
using PersonalAssistant.Core;
using PersonalAssistant.Core.Character;

namespace PersonalAssistant.Companion;

public sealed partial class SharedWindow
{
    readonly Button mic = new(){Height=40,Margin=new Thickness(8,2,8,2),Foreground=Brushes.White};
    readonly TextBlock micHint = new(){Margin=new Thickness(10,2,10,8),TextWrapping=TextWrapping.Wrap};
    CancellationTokenSource? voiceSession;
    SpeechRecognitionEngine? engine;
    RecognizerInfo? recognizer;

    void MicIdle(){
        mic.Content="دیکتهٔ فارسی · فقط پیش‌نویس";
        mic.Background=new SolidColorBrush(Color.FromRgb(20,78,83));
        mic.IsEnabled=recognizer!=null;
    }
    void BuildDictationPanel(){
        var layout=new DockPanel();
        var bar=new StackPanel();
        bar.Children.Add(mic);bar.Children.Add(micHint);
        DockPanel.SetDock(bar,Dock.Bottom);
        layout.Children.Add(bar);
        layout.Children.Add(new ScrollViewer{Content=body,VerticalScrollBarVisibility=ScrollBarVisibility.Auto});
        Content=layout;
        try{
            recognizer=SpeechRecognitionEngine.InstalledRecognizers().FirstOrDefault(r=>DictationDraft.IsPersian(r.Culture));
        }catch{recognizer=null;}
        MicIdle();
        micHint.Text=recognizer==null
            ?"موتور محلی تشخیص گفتار فارسی SAPI پیدا نشد. از ورودی متنی استفاده کنید."
            :"یک جمله، حداکثر ۲۵ ثانیه. فقط روی رایانه، بدون ارسال صدا.";
        mic.Click+=async(_,_)=>{
            if(voiceSession!=null){StopDictation();return;}
            await Run(Dictate);
        };
        StateChanged+=(_,_)=>{if(WindowState==WindowState.Minimized)StopDictation();};
        IsVisibleChanged+=(_,_)=>{if(!IsVisible)StopDictation();};
        PreviewKeyDown+=(_,e)=>{if(e.Key==System.Windows.Input.Key.Escape&&voiceSession!=null){StopDictation();e.Handled=true;}};
        SystemEvents.SessionSwitch+=OnSessionSwitch;
        SystemEvents.PowerModeChanged+=OnPower;
        Closed+=(_,_)=>{SystemEvents.SessionSwitch-=OnSessionSwitch;SystemEvents.PowerModeChanged-=OnPower;};
    }
    void OnSessionSwitch(object sender,SessionSwitchEventArgs e)=>Dispatcher.BeginInvoke(StopDictation);
    void OnPower(object sender,PowerModeChangedEventArgs e){
        if(e.Mode==PowerModes.Suspend)Dispatcher.BeginInvoke(StopDictation);
    }
    void StopDictation(){
        if(voiceSession==null)return;
        voiceSession.Cancel();
        ReleaseMic();
    }
    void ReleaseMic(){
        var previous=engine;
        engine=null;
        if(previous==null)return;
        try{previous.RecognizeAsyncCancel();}catch{}
        try{previous.Dispose();}catch{}
        face.State=CharacterState.Idle;
    }
    // The body of the speech never crosses this boundary. An unreachable or
    // revoked host cancels the current utterance instead of uploading a draft.
    async Task WatchLease(string lease,CancellationTokenSource session){
        var cancel=session.Token;
        try{
            while(!cancel.IsCancellationRequested){
                await Task.Delay(2000,cancel);
                using var request=new HttpRequestMessage(HttpMethod.Get,Endpoint);
                request.Headers.Add("X-Sara-Voice","1");
                request.Headers.Authorization=new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer",token);
                using var deadline=CancellationTokenSource.CreateLinkedTokenSource(cancel);
                deadline.CancelAfter(1500);
                using var response=await client.SendAsync(request,deadline.Token);
                response.EnsureSuccessStatusCode();
                using var state=JsonDocument.Parse(await response.Content.ReadAsStreamAsync(deadline.Token));
                if(!state.RootElement.TryGetProperty("activeLease",out var current)||current.GetString()!=lease)
                    throw new InvalidOperationException();
            }
        }catch{
            if(!cancel.IsCancellationRequested&&ReferenceEquals(session,voiceSession))StopDictation();
        }
    }
    async Task Dictate(){
        if(recognizer==null)return;
        CheckSession();
        var threadId=Selected??throw new InvalidOperationException("ابتدا یک گفتگو انتخاب کنید.");
        var projectId=project;
        string? leaseId=null;
        long leaseEnd=long.MaxValue;
        using var active=new CancellationTokenSource();
        voiceSession=active;
        var clock=Stopwatch.StartNew();
        bool Valid()=>!active.IsCancellationRequested && IsVisible && WindowState!=WindowState.Minimized
            && Selected==threadId && project==projectId && DictationDraft.MayListen(
                DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),leaseEnd,clock.ElapsedMilliseconds,expires);
        var timer=new DispatcherTimer(DispatcherPriority.Send){Interval=TimeSpan.FromMilliseconds(150)};
        timer.Tick+=(_,_)=>{if(!Valid())StopDictation();};
        timer.Start();
        mic.Content="لغو درخواست میکروفون";
        micHint.Text="در حال بررسی مجوز همین گفتگو · میکروفون خاموش";
        try{
            var claim=await Request(JsonSerializer.Serialize(new{action="voiceStart",projectId,threadId,
                consent=true,mode="local_dictation"}),Guid.NewGuid().ToString());
            leaseId=claim["leaseId"]?.ToString();
            leaseEnd=claim["expires"]?.GetValue<long>()??0;
            if(string.IsNullOrWhiteSpace(leaseId)||!Valid())throw new OperationCanceledException();
            var result=new TaskCompletionSource<string?>(TaskCreationOptions.RunContinuationsAsynchronously);
            using var registration=active.Token.Register(()=>result.TrySetCanceled());
            engine=new SpeechRecognitionEngine(recognizer);
            engine.LoadGrammar(new DictationGrammar());
            engine.InitialSilenceTimeout=TimeSpan.FromSeconds(6);
            engine.RecognizeCompleted+=(_,e)=>{
                if(e.Cancelled||e.Error!=null)result.TrySetCanceled();
                else result.TrySetResult(e.Result?.Text);
            };
            if(!Valid())throw new OperationCanceledException();
            mic.Content="● در حال شنیدن · توقف فوری (Esc)";
            mic.Background=Brushes.DarkRed;
            micHint.Text="صدای پیش‌فرض ویندوز · فقط دیکتهٔ محلی";
            face.State=CharacterState.Listening;
            engine.SetInputToDefaultAudioDevice();
            engine.RecognizeAsync(RecognizeMode.Single);
            _=WatchLease(leaseId,active);
            var text=await result.Task;
            if(!Valid())throw new OperationCanceledException();
            var draft=DictationDraft.Append(input.Text,text,input.MaxLength);
            if(draft!=null){
                input.Text=draft;
                input.BringIntoView();
                micHint.Text="پیش‌نویس را پیش از ثبت بررسی کنید. چیزی ارسال نشده است.";
            }else micHint.Text=string.IsNullOrWhiteSpace(text)?"گفتاری تشخیص داده نشد.":"ظرفیت متن کافی نبود. پیش‌نویس قبلی حفظ شد.";
        }catch(OperationCanceledException){micHint.Text="دیکته لغو شد یا مهلت پایان یافت.";}
        catch(InvalidOperationException e) when(leaseId==null){micHint.Text=e.Message;}
        catch{micHint.Text=leaseId==null?"مجوز صدا دریافت نشد. اتصال را بررسی کنید.":"موتور فارسی، دسترسی میکروفون و دستگاه صدا را بررسی کنید.";}
        finally{
            active.Cancel();
            ReleaseMic();
            timer.Stop();
            mic.Content="میکروفون خاموش";
            mic.IsEnabled=false;
            if(leaseId!=null){
                try{await Request(JsonSerializer.Serialize(new{action="voiceStop",projectId,threadId,leaseId}),Guid.NewGuid().ToString());}
                catch{micHint.Text+=" آزادسازی سمت میزبان تأیید نشد. تا پایان مجوز صبر کنید.";}
            }
            voiceSession=null;
            MicIdle();
            if(exiting)_=Dispatcher.BeginInvoke(Close);
        }
    }
}
