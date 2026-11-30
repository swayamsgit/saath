/* Verification only: ?selftest=1 runs scenario checks; ?demo=NAME jumps to a state for screenshots. */
(async function(){
 const q=new URLSearchParams(location.search);
 function fresh(lang){Object.assign(Guide.S,{key:"goal",screen:"phone",misses:0,confusion:false,pending:null,added:false,heard:"",last:null,log:[],silenceAsked:false,convo:false,engine:"key_not_set"});return Guide.start(lang||"hi")}
 if(q.get("selftest")){
  const R=[];const ok=(n,c,d)=>R.push((c?"PASS ":"FAIL ")+n+(d?" -> "+d:""));
  const msg=()=>Guide.S.last.text,key=()=>Guide.S.key,sc=()=>Guide.S.screen;
  await fresh("hi");Guide.S.silenceMs=150;
  Guide.handle("mujhe Swiggy se dahi order karna hai",1);ok("goal -> asks to confirm intent",!!Guide.S.pending&&/theek hai\?/.test(msg()),msg());Guide.handle("haan",1);ok("confirmed -> open Swiggy",key()==="open",msg());
  Guide.handle("haan, khol diya",1);ok("opened -> search step",key()==="search"&&sc()==="swiggy",msg());
  Guide.handle("nahi mil raha",1);ok("nahi mil raha -> kya dikh raha hai",/kya dikh raha/.test(msg()),msg());
  Guide.handle("khana ki photo",1);ok("describe photos -> magnifier hint",/gol sheesha/.test(msg()),msg());
  Guide.handle("blah blah",1);ok("unmatched #1 -> likha/photo",/likha hua dikh raha hai ya photo/.test(msg()),msg());
  Guide.handle("zzz",1);ok("unmatched #2 -> family button shown",Guide.S.misses>=2&&!document.getElementById("family").classList.contains("hide"),"misses="+Guide.S.misses);
  Guide.handle("upar kuch gol sa",1);ok("'upar kuch gol sa' -> hint",/gol sheesha/.test(msg()),msg());
  Guide.tapUI("magnifier");ok("tap magnifier -> type step",key()==="type"&&sc()==="search");
  Guide.handle("dahi",0.4);ok("low confidence -> asks to confirm",!!Guide.S.pending&&/Kya aapne ye kaha/.test(msg()),msg());
  Guide.handle("haan",1);ok("confirm yes -> results",key()==="pick"&&sc()==="results");
  Guide.handle("",1);ok("no speech -> aawaz saaf nahi",/Aawaz saaf nahi/.test(msg()));
  Guide.tapUI("add");Guide.tapUI("cart");ok("cart reached by her taps",key()==="confirm"&&sc()==="cart");
  Guide.handle("tum order kar do",1);ok("guide refuses to order for her",/nahi karti/.test(msg())&&sc()==="cart");
  Guide.tapUI("order");ok("only her tap finishes",sc()==="done");
  // speech-model result mapping (simulated model output, NOT real audio)
  await fresh("hi");Guide.fromModel({transcript:"मुझे स्विगी से दही ऑर्डर करना है",intent:"goal_order",described_item:"none",confidence:.95});Guide.handle("haan",1);ok("model goal_order Devanagari -> confirm -> open",key()==="open",msg());
  Guide.fromModel({transcript:"हाँ जी खोल दिया",intent:"yes",described_item:"none",confidence:.9});Guide.fromModel({transcript:"नहीं मिल रहा",intent:"stuck",described_item:"none",confidence:.9});ok("model stuck -> asks what is on screen",/kya dikh raha/.test(msg()),msg());
  Guide.fromModel({transcript:"ऊपर कुछ गोल सा है",intent:"describes_screen",described_item:"magnifier_or_round_icon",confidence:.9});ok("model description -> magnifier hint",/gol sheesha/.test(msg()),msg());
  Guide.fromModel({transcript:"",intent:"silence_or_noise",described_item:"none",confidence:0});ok("model silence -> noise reply",/Aawaz saaf nahi/.test(msg()));
  await fresh("or");ok("Odia lines in Odia script",/[\u0B00-\u0B7F]/.test(msg()),msg());
  Guide.fromModel({transcript:"ମୁଁ swiggy ରୁ ଦହି order କରିବାକୁ ଚାହୁଁଛି",intent:"goal_order",described_item:"none",confidence:.9});Guide.handle("ହଁ",1);ok("model Odia goal -> confirm -> open",key()==="open",msg());
  Guide.handle("ହଁ ଖୋଲିଲି",1);ok("Odia yes word accepted",key()==="search",msg());
  // upload error handling (stubbed fetch, NOT a real network/quota event)
  {const realFetch=window.fetch;const blob=new Blob([new Uint8Array(200)],{type:"audio/webm"});let status=200,throwIt=false;
   window.fetch=async(u,o)=>{if(String(u).includes("/api/understand")){if(throwIt)throw new Error("offline");return new Response(status===200?JSON.stringify({transcript:"haan",language:"hi",intent:"yes",described_item:"none",confidence:.9}):"{}",{status})}return realFetch(u,o)};
   await fresh("hi");let r=await Guide.submitAudio(blob);ok("upload 200 -> parsed",r==="ok"&&!Guide.S.busy,r);
   status=500;await fresh("hi");r=await Guide.submitAudio(blob);ok("upload 500 -> calm retry message, convo stops",r==="neterr"&&Guide.S.convo===false&&/samajh nahi/.test(Guide.S.last.text),r);
   throwIt=true;await fresh("hi");r=await Guide.submitAudio(blob);ok("offline -> calm retry message",r==="neterr"&&!Guide.S.busy,r);throwIt=false;
   status=429;await fresh("hi");r=await Guide.submitAudio(blob);ok("quota 429 -> switches off AI listening once, no loop",(r==="fallback"||r==="neterr")&&Guide.S.engine==="key_not_set",r);try{window.dispatchEvent(new Event("x"))}catch(e){}
   status=401;let went=0;Guide.S.goLogin=()=>{went++};await fresh("hi");Guide.S.goLogin=()=>{went++};r=await Guide.submitAudio(blob);ok("expired session 401 -> back to login",r==="login"&&went===1,r);Guide.S.goLogin=null;
   window.fetch=realFetch}
  await fresh("hi");Guide.S.silenceMs=150;
  setTimeout(()=>{ok("silence -> kya aap wahan hain",/wahan hain/.test(msg()),msg());
   const pre=document.createElement("pre");pre.id="results";pre.textContent=R.join("\n")+"\n"+(R.some(x=>x.startsWith("FAIL"))?"SOME FAILED":"ALL PASSED");document.body.prepend(pre)},400);
 }
 const d=q.get("demo");
 if(d&&d!=="welcome"){await fresh(d==="odia"?"or":"hi");Guide.S.silenceMs=1e9;Guide.S.tts=true;
  const g=Guide,seq={confusion:()=>{g.handle("mujhe Swiggy se dahi order karna hai",1);g.handle("haan",1);g.handle("haan, khol diya",1);g.handle("nahi mil raha",1)},
   hint:()=>{seq.confusion();g.handle("upar kuch gol sa",1)},miss:()=>{seq.confusion();g.handle("blah",1);g.handle("zzz",1)},
   results:()=>{seq.hint();g.tapUI("magnifier");g.handle("dahi",1)},
   cart:()=>{seq.results();g.tapUI("add");g.tapUI("cart")},odia:()=>{g.handle("dahi order",1);g.handle("ହଁ",1);g.handle("ହଁ",1)},start:()=>{}};
  seq[d]&&seq[d]();}
})();
