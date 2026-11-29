import { submissionOutcome } from './zatcaPayload.ts';

type Status = 'accepted' | 'rejected' | 'unknown';
type Payload = { uuid: string; invoiceHash: string; invoice: string };
type Claim = { created: true; id: string } | { created: false; status: Status | 'sending' };
type ResponseBody = Record<string, unknown>;

export async function clearStandardSimulation(input: {
  payload: Payload;
  claim: () => Promise<Claim>;
  send: (payload: Payload) => Promise<Response>;
  save: (id: string, status: Status, body: ResponseBody) => Promise<void>;
}) {
  const claim = await input.claim();
  if (!claim.created) return { status: claim.status, repeated: true };
  let body: ResponseBody | null = null;
  let httpStatus = 502;
  try {
    const result = await input.send(input.payload);
    httpStatus = result.status;
    const parsed: unknown = await result.json().catch(() => null);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) body = parsed as ResponseBody;
  } catch {
    // A connection failure cannot establish that the authority did not receive the document.
  }
  const status = submissionOutcome('clearance', httpStatus, body, input.payload.uuid);
  await input.save(claim.id, status, body ?? { httpStatus });
  const validation = body?.validationResults as Record<string, unknown> | undefined;
  const codes = (messages: unknown) => Array.isArray(messages) ? messages.flatMap(message => {
    const code = message?.code;
    return typeof code === 'string' && /^[A-Za-z0-9_.-]{1,80}$/.test(code) ? [code] : [];
  }) : [];
  return { status, repeated: false, warnings: codes(validation?.warningMessages), errors: codes(validation?.errorMessages) };
}
