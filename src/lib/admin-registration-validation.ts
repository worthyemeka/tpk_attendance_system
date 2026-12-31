import { classForBirthDate } from "./automatic-class";
import { registrationEligibility } from "./registration-eligibility";

type Child = { firstName:string; lastName:string; dateOfBirth:string; gender:string };
type Guardian = { firstName:string; lastName:string; phone:string; secondaryPhone:string; email:string; relationship:string; address:string };
type ClassOption = { id:number; minAge:number; maxAge:number; displayOrder?:number };
export type RegistrationIssue = { field:string; message:string };

// Match the Nigerian phone normalization accepted by the registration API.
export function validRegistrationPhone(value:string):boolean {
  let digits=value.replace(/\D/g,"");
  if(digits.startsWith("234")&&digits.length===13)digits="0"+digits.slice(3);
  return /^0\d{10}$/.test(digits);
}

export function registrationIssues(input:{
  guardian:Guardian; children:Child[]; campusId:number; classesReady:boolean;
  classes:ClassOption[]; today:string;
}):RegistrationIssue[] {
  const {guardian:g,children,campusId,classesReady,classes,today}=input;
  const issues:RegistrationIssue[]=[];
  const add=(field:string,message:string)=>issues.push({field,message});
  if(!campusId)add("campus","Choose the family’s campus.");
  else if(!classesReady)add("campus","The campus classes have not loaded. Retry loading them before continuing.");
  if(!g.firstName.trim())add("guardian-first","Enter the guardian’s first name.");
  if(!g.lastName.trim())add("guardian-last","Enter the guardian’s last name.");
  if(!validRegistrationPhone(g.phone))add("guardian-phone","Enter a complete Nigerian phone number, such as 0803 123 4567.");
  if(!g.relationship.trim()||g.relationship==="Other")add("guardian-relationship","Select or enter the guardian’s relationship to the child.");
  if(g.secondaryPhone.trim()&&!validRegistrationPhone(g.secondaryPhone))add("guardian-secondary","Check the second phone number or leave it blank.");
  if(g.email.trim()&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(g.email.trim()))add("guardian-email","Check the email address or leave it blank.");
  if(!g.address.trim())add("guardian-address","Enter the guardian’s home address.");
  children.forEach((child,index)=>{
    const prefix="child-"+index+"-";
    const label="Child "+(index+1)+": ";
    if(!child.firstName.trim())add(prefix+"first",label+"enter a first name.");
    if(!child.lastName.trim())add(prefix+"last",label+"enter a last name.");
    const eligibility=registrationEligibility(child.dateOfBirth,today);
    if(eligibility!=="ELIGIBLE")add(prefix+"dob",label+(eligibility==="UNDER_THREE"?"registration starts at age 2.":"enter a valid date of birth."));
    if(!["MALE","FEMALE"].includes(child.gender))add(prefix+"gender",label+"select a gender.");
    if(eligibility==="ELIGIBLE"&&classesReady&&!classForBirthDate(classes,child.dateOfBirth,today))
      add(prefix+"dob",label+"no class matches this age at the selected campus.");
  });
  return issues;
}
