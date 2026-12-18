// The success alert must be acknowledged before closing the existing form.
// The emulated API neither contacts the Worker nor claims that email was sent.
export async function submitSupportMessage({simulated,send,notify,close}){
  if(simulated){
    notify('Sample support message accepted. No email was sent in Emulated API mode.');
  }else{
    const response=await send(),data=await response.json();
    if(!response.ok||data.success!==true)throw Error(data.error?.message||'Unable to send your message.');
    notify('Email sent successfully!');
  }
  close();
}
