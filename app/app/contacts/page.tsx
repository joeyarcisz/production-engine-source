import { redirect } from "next/navigation";

export default function ContactsRedirect() {
  redirect("/app/people");
}
