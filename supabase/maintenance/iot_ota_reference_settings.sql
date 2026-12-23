-- Correct only future reservation-based PIN selection. Do not bump revision:
-- revision changes requeue existing jobs. Never rewrite state.pin or deliveries.
update omg_private.iot_connections
set pin_strategy=case when pin_strategy='beds_booking' then 'booking' else pin_strategy end,
    pin_strategy_secondary=case when pin_strategy_secondary='beds_booking' then 'booking' else pin_strategy_secondary end
where pin_strategy='beds_booking' or pin_strategy_secondary='beds_booking';
