// Listening state is separate from the editing selection. End is exclusive,
// silence stays silence, and overlapping cues use the most recently started.
export function cueAtTime(cues,time){
  if(!Number.isFinite(time)||time<0)return null;
  let active=null;
  for(const cue of cues)if(cue.start<=time&&time<cue.end&&(!active||cue.start>active.start))active=cue;
  return active;
}
export function playbackPosition(project,audioTime){
  return {relative:audioTime,projectTime:project.tcStart+project.rangeStart+audioTime,cue:cueAtTime(project.cues,audioTime)};
}
