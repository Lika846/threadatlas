// Test worker for `hierarchy-host.ts` (D4.1c): fails with an ordinary error before saying it
// started, as a crash whose "started" message arrives after the error would look. The host must
// not compute inline. No data, no files, no output.
throw new Error("synthetic failure before the started message");
