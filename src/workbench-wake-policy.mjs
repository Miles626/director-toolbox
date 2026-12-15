// Native relay heartbeats may deliver to an existing owner, but cannot start
// a stopped subtitle workbench. A user opening the workbench still starts it.
export function passiveRelayMayConnect(state){return state?.running===true&&state.phase==='ready';}
