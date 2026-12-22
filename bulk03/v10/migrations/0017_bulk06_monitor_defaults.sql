UPDATE v10_background_settings
SET tf='5m'
WHERE account='ASSTRADES';

UPDATE v15_monitor_settings
SET payload=json_set(
 payload,
 '$.markets',json('["BTCUSD","ETHUSD"]'),
 '$.indicators',json('["WMA12H","WMA12C","WMA12L","EMA21C","EMA50H","EMA50C","EMA50L","WMA144H","WMA144C","WMA144L","EMA200H","EMA200C","EMA200L","VWAPC"]'),
 '$.strategies',json('[]'),
 '$.images',json('[]'),
 '$.signalTf','5m',
 '$.breakoutEntry',json('true'),
 '$.retestEntry',json('true'),
 '$.buyEntry',json('true'),
 '$.sellEntry',json('true'),
 '$.every5mStatus',json('true'),
 '$.frames',json('["1m","3m","5m","15m","30m","1h","2h","4h","6h","1d"]'),
 '$.alertFrames',json('["1m","3m","5m","15m","30m","1h","2h","4h","6h","1d"]'),
 '$.alerts',json('["status","cross","break","retest"]'),
 '$.charts',json('true'),
 '$.summary',json('true'),
 '$.hdChart',json('true'),
 '$.darkChart',json('false'),
 '$.telegramText',json('true'),
 '$.master',json('true'),
 '$.levels',json('true'),
 '$.details',json('true')
)
WHERE account='ASSTRADES' AND json_valid(payload);
