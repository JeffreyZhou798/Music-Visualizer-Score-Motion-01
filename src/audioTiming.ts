type OutputClock={contextTime?:number;performanceTime?:number};

/** Map the audio graph's song position to the sample reaching the speakers now.
 * Captured audio is tapped before the speakers, so exports use the graph clock.
 */
export function audibleSongTime(songTime:number,contextTime:number,nowMs:number,
  timestamp:OutputClock|undefined,rate:number,recording:boolean,fallbackLatency=0){
  if(recording)return songTime;
  const {contextTime:outputContext=0,performanceTime:outputPerformance=0}=timestamp??{};
  const elapsed=nowMs-outputPerformance;
  const valid=Number.isFinite(outputContext)&&Number.isFinite(outputPerformance)
    &&outputContext>0&&outputPerformance>0&&elapsed>=0&&elapsed<250;
  const safeFallback=Number.isFinite(fallbackLatency)?Math.max(0,fallbackLatency):0;
  const outputTime=valid?outputContext+elapsed/1000:contextTime-safeFallback;
  const delay=Math.max(0,Math.min(.5,contextTime-outputTime));
  return songTime-delay*rate;
}
