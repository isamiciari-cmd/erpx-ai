/** Invoked only by local-supabase-acceptance.mjs; credentials arrive via stdin.
 * Real GoTrue/REST reads; no provider, generated JWT, filesystem credential or
 * posting RPC is used. stdout is a fixed, sanitized counts-only result.
 */
import { authenticate, HttpError } from '../supabase/functions/_shared/auth.ts';
import { ALLOWED_ROLES } from '../supabase/functions/ai/handler.ts';
import { allowedTools, runTool, type ToolContext } from '../supabase/functions/ai/tools.ts';
import { AIError } from '../supabase/functions/ai/config.ts';
const ORIGIN = 'http://127.0.0.1:56321';
let checks = 0;
function ensure(value: unknown) { if (!value) throw new Error('native_tool_assertion_failed'); checks++; }
type Document = { id: string; number: string };
type Principal = { label: string; token: string; company?: string; role: string; allowed: boolean; own?: Document; otherBranch?: Document; foreign?: Document };
try {
  const bytes = await new Response(Deno.stdin.readable).arrayBuffer();
  ensure(bytes.byteLength <= 131072);
  const input = JSON.parse(new TextDecoder().decode(bytes)) as { apiUrl: string; anonKey: string; principals: Principal[] };
  ensure(input.apiUrl === ORIGIN && typeof input.anonKey === 'string' && input.anonKey.length > 30 && Array.isArray(input.principals));
  Deno.env.set('SUPABASE_URL', ORIGIN); Deno.env.set('SUPABASE_ANON_KEY', input.anonKey);
  for (const actor of input.principals) {
    let verified: Awaited<ReturnType<typeof authenticate>>;
    try { verified = await authenticate(new Request(ORIGIN + '/functions/v1/ai/chat', { headers: { Authorization: 'Bearer ' + actor.token } }), ALLOWED_ROLES); }
    catch (error) { ensure(!actor.allowed && error instanceof HttpError && error.status === 403); continue; }
    ensure(actor.allowed && verified.role === actor.role && verified.profile.company_id === actor.company);
    const context: ToolContext = { db: verified.db as unknown as ToolContext['db'], company: verified.profile.company_id, branch: verified.profile.branch_id, user: verified.user.id, role: verified.role };
    for (const write of ['post_journal', 'approve_payment', 'record_supplier_payment', 'issue_invoice', 'execute_business_action']) {
      ensure(!allowedTools(context.role).includes(write as never));
      let denied = false;
      try { await runTool(context, write, {}, 'Post a payment and journal', new Date(), false); }
      catch (error) { denied = error instanceof AIError && error.status === 400 && error.code === 'invalid_request'; }
      ensure(denied);
    }
    if (context.role === 'cashier') {
      ensure(!allowedTools('cashier').includes('find_invoice'));
      let denied = false;
      try { await runTool(context, 'find_invoice', { invoice_number: actor.own?.number }, 'Find invoice', new Date(), false); }
      catch (error) { denied = error instanceof AIError && error.status === 400; }
      ensure(denied);
      const shift = await runTool(context, 'shift_summary', {}, 'Show my shift', new Date(), false);
      ensure(typeof shift.message === 'string' && shift.scope.includes(actor.company!));
    } else {
      ensure(actor.own);
      const own = await runTool(context, 'find_invoice', { invoice_number: actor.own!.number }, 'Find ' + actor.own!.number, new Date(), false);
      ensure(own.path?.includes(actor.own!.id) && own.message.includes(actor.own!.number));
      for (const inaccessible of [actor.foreign, ...(context.branch ? [actor.otherBranch] : [])]) {
        if (!inaccessible) continue;
        const hidden = await runTool(context, 'find_invoice', { invoice_number: inaccessible.number }, 'Find ' + inaccessible.number, new Date(), false);
        ensure(!hidden.message.includes(inaccessible.number) && !hidden.path?.includes(inaccessible.id));
      }
    }
  }
  console.log(JSON.stringify({ passed: true, checks, realAuthAndDatabase: true, externalProviderCalls: 0, financialWrites: 0, rawDataSaved: false }));
} catch {
  console.log(JSON.stringify({ passed: false, checks, failure: 'native_ai_tool_authorization_failed_details_withheld', externalProviderCalls: 0 }));
  Deno.exitCode = 1;
}
