import { redirect } from "next/navigation";

// S3: the old public incident workspace is retired (it read a public feed of every report). Coordinators work in /ops.
export default function IncidentsPage() {
  redirect("/ops");
}
