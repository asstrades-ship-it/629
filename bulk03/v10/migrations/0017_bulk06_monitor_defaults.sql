UPDATE v10_background_settings
SET tf='5m'
WHERE account='ASSTRADES';

-- Fill missing monitor defaults without replacing any saved user selections.
-- Existing market, indicator, strategy, image and chart preferences win over defaults.
UPDATE v15_monitor_settings
SET payload=json_patch(
 json_object(
  'markets',json('["BTCUSD"]'),
  'indicators',json('["WMA12H","WMA12C","WMA12L","EMA21C","EMA50H","EMA50C","EMA50L","WMA144H","WMA144C","WMA144L","EMA200H","EMA200C","EMA200L","VWAPC"]'),
  'strategies',json('[]'),
  'images',json('[]'),
  'signalTf','5m',
  'breakoutEntry',json('true'),
  'retestEntry',json('true'),
  'buyEntry',json('true'),
  'sellEntry',json('true'),
  'every5mStatus',json('false'),
  'frames',json('["1m","3m","5m","15m","30m","1h","2h","4h","6h","1d"]'),
  'alertFrames',json('["1m","3m","5m","15m","30m","1h","2h","4h","6h","1d"]'),
  'alerts',json('["status","cross","break","retest"]'),
  'charts',json('true'),
  'summary',json('false'),
  'hdChart',json('false'),
  'darkChart',json('false'),
  'telegramText',json('true'),
  'master',json('true'),
  'levels',json('false'),
  'details',json('true')
 ),
 payload
)
WHERE account='ASSTRADES' AND json_valid(payload);
