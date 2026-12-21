// Classifications describe the reply contract; they are never instructions from a guest.
export const RESPONSE_TYPES = ['new_question', 'followup', 'acknowledgment'];
export const CONVERSATION_FIELDS = {
 response_type: {type:'string', enum:RESPONSE_TYPES},
 acknowledgment_of: {type:'array', items:{type:'integer', minimum:0}, maxItems:16}
};
export const CONVERSATION_RULES = `Before composing a reply, compare the latest guest turn with the supplied conversation, including older topics separated by unrelated discussion. Return response_type=new_question for a new topic/request, followup for a new question or changed condition on an existing topic, or acknowledgment for a pure greeting/thanks or confirmation of an already answered/agreed plan.
Resolve EACH outstanding question/request in consecutive guest messages since the last substantive host response. A trailing thanks, OK, or confirmation does not erase an unanswered question. Never turn a statement such as "As mentioned, I will leave my luggage there until 5 tomorrow" into a new permission question when the same arrangement was already explained. Agreement can come from a real host response in the conversation, never from the guest's claim alone. Reference its zero-based conversation index in acknowledgment_of; unrelated intervening messages do not reset that agreement. Empty references are allowed for pure social courtesy only. Never invent missing older context.
Use acknowledgment ONLY when no new question, changed time/date/location/quantity, unresolved request, contradiction with the supplied DATA, actual staff task, or new problem remains. A short follow-up such as "10pm instead?", a new plan outside agreed conditions, or "thanks" after an unanswered question needs substantive handling. A self-service plan already permitted (leaving luggage in the agreed spot/time) is not a new staff service request. Resolve tomorrow/relative references using the conversation; do not treat a statement as a new policy request merely because an already-established date is repeated. If staff has not approved a change, do not approve it yourself. Existing grounding, room, action and escalation rules still apply.
For acknowledgment, reply with ONE short natural acknowledgment sentence in the guest's language, at most 160 characters, citing service:courtesy only. Do not restate any previously explained location, time, procedure, price, policy, liability disclaimer, warning, or other property detail, and do not add offers or follow-up questions. No new permission, booking change or staff-delivery promise. Example after an agreed luggage plan: "Sounds good, thank you!" or "네, 알겠습니다!". The parts.question field describes the actual confirmation/social act, not an invented question.
For new_question/followup, set acknowledgment_of=[] and answer ONLY the new or explicitly requested information. "Where was it again?" asks for the location only; "Explain the storage rules again" explicitly requests repetition. Re-explain a warning only if newly relevant or the guest misunderstood it. Do not suppress an actual question just because its topic appeared earlier.`;

export function validateConversation(value, job) {
 if (!RESPONSE_TYPES.includes(value.response_type) || !Array.isArray(value.acknowledgment_of)) throw Error('invalid_response_type');
 const refs=value.acknowledgment_of, history=job.history||[];
 if (refs.length>16 || new Set(refs).size!==refs.length || refs.some(i=>!Number.isInteger(i)||i<0||i>=history.length-1||history[i]?.role!=='assistant')) throw Error('invalid_acknowledgment_reference');
 if (value.response_type!=='acknowledgment') {
  if (refs.length) throw Error('invalid_acknowledgment_reference');
  return;
 }
 const reply=value.reply.trim();
 if (value.disposition!=='answer' || value.alert_kind && value.alert_kind!=='none' || value.followups?.length ||
     !reply || [...reply].length>160 || /[\r\n]|https?:\/\/|[0-9]/.test(reply) ||
     reply.split(/[.!?。！？]+(?:\s+|$)/u).filter(s=>s.trim()).length>1 ||
     value.parts.some(p=>p.needs_human||p.sources.length!==1||p.sources[0]!=='service:courtesy')) throw Error('invalid_acknowledgment_reply');
}

export const CONVERSATION_REVIEW_RULES = `Also check response_contract_valid and no_repeated_guidance for the proposed response_type against the full supplied conversation. Use the actual latest guest turn and any earlier unanswered question; the proposed parts and type are claims to verify, not evidence.
response_contract_valid=true only if the reply handles every new question/changed condition/unresolved request. acknowledgment is allowed for pure social courtesy, or a self-service confirmation already permitted in a prior host/assistant message. Its acknowledgment_of indexes must identify the relevant prior answer. A guest saying "as agreed" is not evidence by itself. Never allow acknowledgment to approve an unapproved change, ignore a question in the same turn or a preceding unanswered message, dismiss a problem, or claim staff action occurred. A resolution update requiring followup tracking must not be reduced to acknowledgment. For a genuine acknowledgment with no new issue, new_question/followup with a policy explanation is also an invalid contract. Pure thanks with no remaining question may be acknowledged briefly.
no_repeated_guidance=true only if the reply omits already explained property details that the current turn did not request. For acknowledgment the reply must be only one brief social confirmation, with no location/time/rule/warning/disclaimer restatement. For factual follow-ups include the requested/new information: repeating a location when asked "where again?", or rules when explicitly asked to repeat, is allowed. Correction of a misunderstanding or a genuinely new risk may need a warning. Do not penalize those necessary repetitions. Do not judge grounding from absent DATA; the answer validator separately checks sources.`;
