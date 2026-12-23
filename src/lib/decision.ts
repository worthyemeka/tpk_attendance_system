// Native modal focus, Escape and focus restoration, also when opened over a profile.
function decision(label:string, message:string, action:string, maximum?:number) {
  return new Promise<FormData|null>(resolve=>{
    const dialog=document.createElement("dialog");
    dialog.className="tpk-decision";
    dialog.setAttribute("aria-label",label);
    const form=document.createElement("form");
    const title=document.createElement("h2");
    title.textContent=label;
    const body=document.createElement("p");
    body.textContent=message;
    form.append(title,body);
    if(maximum){
      const count=document.createElement("label");
      count.textContent="Additional weeks";
      const input=document.createElement("input");
      Object.assign(input,{type:"number",min:"1",max:String(maximum),value:"1",required:true});
      input.name="weeks";
      count.append(input);
      const note=document.createElement("label");
      note.textContent="Reason for extension (optional)";
      const field=document.createElement("textarea");
      field.name="reason";
      note.append(field);
      form.append(count,note);
    }
    const footer=document.createElement("footer");
    const cancel=document.createElement("button");
    cancel.type="button";
    cancel.textContent="Cancel";
    cancel.onclick=()=>dialog.close();
    const submit=document.createElement("button");
    submit.type="submit";
    submit.textContent=action;
    footer.append(cancel,submit);
    form.append(footer);
    dialog.append(form);
    form.onsubmit=e=>{e.preventDefault();dialog.close("confirmed")};
    dialog.onclick=e=>{if(e.target===dialog)dialog.close()};
    dialog.onclose=()=>{
      dialog.remove();
      resolve(dialog.returnValue==="confirmed"?new FormData(form):null);
    };
    document.body.append(dialog);
    dialog.showModal();
  });
}

export async function confirmAction(message:string){
  const action=message.split(" ")[0];
  const label=action==="Delete"?"Delete review":action==="Import"?"Import records":action==="Remove"?"Remove probation":"Confirm weekly review";
  return Boolean(await decision(label,message,action==="Delete"?"Delete":action==="Import"?"Import":"Continue"));
}

export async function extendWeeks(total:number){
  const maximum=Math.min(8,12-total);
  if(maximum<1)return null;
  const data=await decision("Extend probation",`This teacher has ${total} scheduled weeks. Add up to ${maximum} more for supported serving.`,"Extend probation",maximum);
  return data?{weeks:Number(data.get("weeks")),reason:String(data.get("reason")).trim()||"Additional supported serving requested."}:null;
}
