// The button people keep in their bookmarks bar. It opens our window and, when that window asks, hands it the page as the person sees it:
// signed in, and with everything already loaded. A server that reads the address by itself gets less than that.

/** What our window says to the page behind it, and what the page answers. */
export const ASKS = 'clip?'
export interface Handed { k: 'clip'; html: string; sel: string; title: string; /** A browser wraps a picture or a PDF opened by itself in a page of its own; this says what it really is. */ type: string }

/** The code behind the button. It answers only the window it opened, and only while that window shows our own site. */
export const clipCode = (origin: string) => 'javascript:' + encodeURIComponent(`(()=>{
const o=${JSON.stringify(origin)},e=encodeURIComponent,at=o+'/clip?u='+e(location.href.slice(0,3000))+'&t='+e(document.title.slice(0,200)),
w=open(at+'&w=1','_blank','popup,width=520,height=740,left='+Math.max(0,screenX+outerWidth-560)+',top='+Math.max(0,screenY+70));
if(!w){location.href=at;return}
addEventListener('message',m=>{if(m.source!==w||m.origin!==o||m.data!=='${ASKS}')return;
const s=getSelection(),d=document.createElement('div');if(s&&!s.isCollapsed)for(let i=0;i<s.rangeCount;i++)d.append(s.getRangeAt(i).cloneContents());
w.postMessage({k:'clip',html:document.documentElement.outerHTML.slice(0,6e6),sel:d.innerHTML.slice(0,3e6),title:document.title,type:document.contentType},o)})
})()`.replace(/\n/g, ''))
