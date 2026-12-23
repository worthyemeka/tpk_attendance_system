import Link from "next/link";
import { TeacherPassword } from "@/components/teacher-password";
import { pageMetadata } from "@/lib/seo";
export const metadata = pageMetadata("/teacher/forgot-password");

export default function Page(){
  return <section className="key-page"><div>
    <Link href="/teacher/login">← Back to sign in</Link>
    <TeacherPassword mode="reset-password"/>
  </div></section>;
}
