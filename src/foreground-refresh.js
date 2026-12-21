// A refresh started before account restoration may have used read-only credentials.
// Once restoration completes, wait for that request to finish and fetch again using
// the newly restored session. Joining the old request alone can leave stale readings.
export async function refreshAfterPending(getPending,refresh){
 const previous=getPending();
 if(previous)try{await previous;}catch{/* The fresh request gets its own error handling. */}
 return refresh();
}
