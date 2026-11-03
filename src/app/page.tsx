import { redirect } from "next/navigation";

// The responder workspace is the home screen.
export default function Home() {
  redirect("/incidents");
}
