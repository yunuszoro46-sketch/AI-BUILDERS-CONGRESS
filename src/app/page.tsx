import { redirect } from "next/navigation";

// The public entry point is the report form (citizens never need an account). Coordinators sign in at /login and work
// in /ops.
export default function Home() {
  redirect("/report");
}
