// Keep the printed ownership-code format visible while typing/pasting. Do not
// silently remove invalid letters or truncate a different code: the normal
// ownership validator must still reject invalid or oversized values.
export function compactOwnershipInput(value){return String(value??'').replace(/[\s-]/gu,'').toUpperCase();}
export function formatOwnershipInput(value){return compactOwnershipInput(value).match(/.{1,4}/gu)?.join('-')??'';}
export function formatOwnershipField(input){
 const value=input.value,start=input.selectionStart,end=input.selectionEnd,formatted=formatOwnershipInput(value);
 if(formatted===value)return;
 input.value=formatted;
 if(start===null||end===null)return;
 const position=count=>{if(count<=0)return 0;let seen=0;for(let i=0;i<formatted.length;i++){if(formatted[i]!=='-'&&++seen===count)return i+1;}return formatted.length;};
 input.setSelectionRange(position(compactOwnershipInput(value.slice(0,start)).length),position(compactOwnershipInput(value.slice(0,end)).length));
}
export function installOwnershipInputMask(root=document){
 for(const field of root.querySelectorAll('[data-ownership-code]')){field.addEventListener('input',()=>formatOwnershipField(field));formatOwnershipField(field);}
}
