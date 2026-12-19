/** The audio clock keeps running; only unnecessary drawings between captured frames are skipped. */
export function captureFrame(now:number,nextAt:number,fps:number){
  const interval=1000/(fps===30||fps===120?fps:60);
  if(Number.isFinite(nextAt)&&now+.5<nextAt)return {render:false,nextAt};
  return {render:true,nextAt:Number.isFinite(nextAt)&&now-nextAt<interval?nextAt+interval:now+interval};
}
