/* Devvy stats: no cookies, no storage, no IDs */
(function(w,d,n,L){var s=d.currentScript,A=function(k){return s&&s.getAttribute(k)},api=A('data-api')||'/api/hit',
S=A('data-site')||(/^app\./.test(L.hostname)?'app':'web'),l,P=history.pushState;
function T(e,p){var r=new URLSearchParams(L.search),x=w.innerWidth;r=r.get('ref')||r.get('utm_source');
try{if(!r&&d.referrer){r=new URL(d.referrer).hostname;if(r==L.hostname)r=''}}catch(_){}
n.sendBeacon&&n.sendBeacon(api,JSON.stringify({site:S,path:L.pathname,referrer:r||'',event:e||'',props:p||{},
screen:x<640?'mobile':x<1024?'tablet':'desktop'}))}
w.devvyTrack=function(){};
if(n.doNotTrack=='1'||n.globalPrivacyControl||n.webdriver||/^(localhost|127\.)/.test(L.hostname)&&!A('data-local'))return;
w.devvyTrack=function(e,p){T(String(e),p)};
function V(){if(L.pathname!=l){l=L.pathname;T()}}
history.pushState=function(){P.apply(this,arguments);V()};w.addEventListener('popstate',V);
function C(v){var a=v.target.closest&&v.target.closest('a[href]'),t,g;if(!a)return;
g=function(k){return a.getAttribute('data-'+k)||''};t=g('track');
if(!t&&/\/releases\/(latest\/)?download\//.test(a.href))t='download';
if(t)T(t,{asset:g('asset')||(t=='download'?a.pathname.split('/').pop():''),platform:g('platform'),tool:g('tool')});
else if(a.hostname=='github.com')T('outbound',{to:'github.com'+a.pathname.split('/').slice(0,4).join('/')})}
d.addEventListener('click',C,true);d.addEventListener('auxclick',C,true);V()
})(window,document,navigator,location);
