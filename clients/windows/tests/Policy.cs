using System;
using System.Globalization;
using PersonalAssistant.Core;
static void Check(bool ok){
    if(!ok)throw new Exception("Dictation policy failed");
}
Check(DictationDraft.IsPersian(CultureInfo.GetCultureInfo("fa-IR")));
Check(!DictationDraft.IsPersian(CultureInfo.GetCultureInfo("en-US")));
Check(DictationDraft.Append("سلام"," سارا ",300)=="سلام سارا");
Check(DictationDraft.Append("سلام","سارا",4)==null);
Check(DictationDraft.Append("سلام","  ",300)==null);
Check(DictationDraft.Append("","سلام",4)=="سلام");
Check(DictationDraft.MayListen(10,11,24999,20));
Check(!DictationDraft.MayListen(10,11,25000,20));
Check(!DictationDraft.MayListen(10,10,1,20));
Check(!DictationDraft.MayListen(10,11,1,10));
Console.WriteLine("PASS 10 local dictation policy checks. No microphone or SAPI hardware tested.");
