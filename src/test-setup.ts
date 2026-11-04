import { setAfterRunnerForTests } from "@/lib/after-response";

// Like after() in production, work scheduled for after a response does not run inside the request. Outside a real
// request after() is unavailable, so without this every route test would run the AI assessment immediately. Tests about
// the assessment install their own runner and run the tasks themselves (submit.test.ts, report-assess.test.ts).
setAfterRunnerForTests(() => {});
