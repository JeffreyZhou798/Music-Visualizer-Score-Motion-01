import {useId,useState,type ReactNode,type KeyboardEvent,type CSSProperties} from 'react';

type Item={key:string;label:string;content:ReactNode};

/** Local navigation only: changing pages never changes the animation settings. */
export function ControlTabs({items}:{items:Item[]}){
  const id=useId();
  const [selected,setSelected]=useState(items[0].key);
  const [direction,setDirection]=useState(1);
  const select=(key:string)=>{
    if(key===selected)return;
    setDirection(items.findIndex(item=>item.key===key)>items.findIndex(item=>item.key===selected)?1:-1);
    setSelected(key);
  };
  const onKeyDown=(event:KeyboardEvent<HTMLButtonElement>,index:number)=>{
    const next=event.key==='ArrowRight'?(index+1)%items.length:
      event.key==='ArrowLeft'?(index+items.length-1)%items.length:
      event.key==='Home'?0:event.key==='End'?items.length-1:-1;
    if(next<0)return;
    event.preventDefault();select(items[next].key);
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  };
  return <div className="control-tabs" style={{'--panel-direction':direction} as CSSProperties}>
    <div className="control-tab-list" role="tablist" aria-label="画面参数分类"
      style={{'--control-tab-count':items.length,'--control-tab-index':Math.max(0,items.findIndex(item=>item.key===selected))} as CSSProperties}>
      {items.map((item,index)=><button key={item.key} type="button" role="tab" id={`${id}-${item.key}-tab`}
        aria-selected={selected===item.key} aria-controls={`${id}-${item.key}-panel`} tabIndex={selected===item.key?0:-1}
        onKeyDown={event=>onKeyDown(event,index)} onClick={()=>select(item.key)}>{item.label}</button>)}
    </div>
    {items.map(item=><div key={item.key} className="control-tab-panel" role="tabpanel" id={`${id}-${item.key}-panel`}
      aria-labelledby={`${id}-${item.key}-tab`} hidden={selected!==item.key}>{item.content}</div>)}
  </div>;
}
