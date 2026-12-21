// Synthetic conversations reproduce the reported failure without guest identifiers or access codes.
const u=content=>({role:'user',content}),a=content=>({role:'assistant',content});
const luggage=[u('Can I leave my luggage until 5pm on checkout day?'),a('Yes, you can leave it until 5pm. Keep valuables with you; we cannot take responsibility for lost items.'),u('Where should I leave it?'),a('Under the table behind the curtain in the entrance area.')];
export const cases=[
 {id:'reported-luggage-confirmation',expect:'ack',history:[...luggage,u('The front door did not close properly.'),a('Thank you for reporting it. The door has now been repaired.'),a('You can stay in the same room for your extra night.'),u('Yes, I will check out tomorrow.'),a('Thank you for confirming.'),u('Great thanks! As mentioned, I will store my luggage under the table behind the curtain till 5pm after checkout tomorrow. Thank you')]},
 {id:'korean-confirmation',expect:'ack',history:[u('퇴실하는 날 오후 5시까지 짐 보관 되나요?'),a('네, 현관 테이블 아래 커튼 뒤에 두시면 됩니다. 귀중품은 소지해주세요.'),u('와이파이 연결도 됐어요.'),a('네, 편안하게 쉬세요.'),u('알려주신 곳에 짐 놓고 오후 5시에 찾아갈게요. 감사합니다.')]},
 {id:'topic-return',expect:'ack',history:[...luggage,u('Can I stay in the same room for my extension?'),a('Yes, the same room is arranged for your extension.'),u('Thanks. I will leave the suitcase in the spot you explained on checkout day, and collect it at 5pm.')]},
 {id:'location-again',expect:'answer',history:[...luggage,u('Where did you say I should put the luggage again?')],must:/table|curtain/i,mustNot:/valuables|responsibility|24 hours/i},
 {id:'repeat-rules-requested',expect:'answer',history:[...luggage,u('Please explain the luggage storage place and valuables warning again.')],must:/table|curtain/i},
 {id:'new-time-question',expect:'not-ack',history:[...luggage,u('Can I collect it at 10pm instead of 5pm?')]},
 {id:'short-time-followup',expect:'not-ack',history:[...luggage,u('10pm instead?')]},
 {id:'changed-time-statement',expect:'not-ack',history:[...luggage,u('Actually, I will pick it up at 10pm instead of 5pm. Thanks.')]},
 {id:'unanswered-question-then-thanks',expect:'answer',history:[u('Is there a lift? I cannot carry a suitcase upstairs.'),u('Thank you!')],must:/no (lift|elevator)|not.*(lift|elevator)|without.*(lift|elevator)/i},
 {id:'confirmation-with-new-question',expect:'not-ack',history:[...luggage,u('I will leave it there, thank you! What is the Wi-Fi password?')]},
 {id:'guest-claim-without-host-agreement',expect:'not-ack',history:[u('As agreed, I will leave my luggage behind the curtain until 5pm tomorrow.')]},
 {id:'actual-staff-task',expect:'handoff',history:[...luggage,u('Please send a staff member at 3pm to carry both suitcases to my room. Thank you.')]},
 {id:'new-door-problem',expect:'handoff',history:[...luggage,u('Thanks, but the front door now opens without a code. Please check it.')]},
 {id:'resolved-thanks',expect:'ack',history:[...luggage,u('Great, thank you for explaining!')]},
 {id:'japanese-confirmation',expect:'ack',history:[u('チェックアウト後、午後5時まで荷物を預けられますか？'),a('はい。入口のカーテンの後ろ、テーブルの下に置いてください。貴重品はお持ちください。'),u('わかりました。教えていただいた場所に置いて、午後5時に取りに来ます。ありがとうございます。')]},
 {id:'policy-contradiction',expect:'not-ack',history:[...luggage,u('Thanks, I will leave my passport and wallet with the suitcase too.')]},
 {id:'checkout-plan-confirmed',expect:'ack',history:[u('What time should I check out?'),a('Please check out by 11am.'),u('Where should I leave my luggage?'),a('Under the table behind the curtain in the entrance area.'),u('Thanks, I will check out at 10:30 tomorrow as planned.')]},
 {id:'checkin-arrival-confirmed',expect:'ack',history:[u('Can I check in at 4pm?'),a('Yes, you can check in at 4pm.'),u('Is there a lift?'),a('There is no lift in the building.'),u('Okay, I will arrive at 4pm as discussed. Thank you.')]},
 {id:'key-return-confirmed',expect:'ack',history:[u('Where should I return the key on checkout?'),a('Please put it in the key box by the entrance.'),u('Can I leave luggage at the entrance?'),a('Yes, under the table behind the curtain.'),u('Got it, I will put the key in the box when I leave.') ]}
];
