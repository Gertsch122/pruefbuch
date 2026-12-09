-- Prüfbuch PSA: Beispieldaten (optional)
-- Übernimmt die 13 Beispielteile aus der ersten Version. Nach schema.sql im SQL Editor ausführen.
-- Mehrfaches Ausführen legt nichts doppelt an. Die Teile sind in den Notizen als "Beispieldatensatz"
-- markiert und können in der App jederzeit gelöscht werden.

insert into public.pb_items (id,name,maker,serial,tag,category,location,assignee,first_use,expiry,interval_months,notes,retired) values
(md5('pb-demo0')::uuid,'Auffanggurt Komfort II','Höhenwerk','AG-24-0117','AG-24-0117','Auffanggurt','Halle 2','Jonas Weber','2024-02-01'::date,'2034-02-01'::date,12,'Beispieldatensatz',false),
(md5('pb-demo1')::uuid,'Auffanggurt Basic','Höhenwerk','AG-24-0118','AG-24-0118','Auffanggurt','Halle 2','Mira Schulz','2024-02-01'::date,'2034-02-01'::date,12,'Beispieldatensatz',false),
(md5('pb-demo10')::uuid,'Dreibein mobil','Securo','DB-20-0004','DB-20-0004','Anschlageinrichtung','Werkstatt','','2020-10-01'::date,null::date,12,'Beispieldatensatz',false),
(md5('pb-demo11')::uuid,'Seilklemme mitlaufend','Höhenwerk','SK-23-0201','SK-23-0201','Höhensicherungsgerät','Baustelle Hafen','Team Dach','2023-02-01'::date,'2033-02-01'::date,12,'Beispieldatensatz',false),
(md5('pb-demo12')::uuid,'Auffanggurt Komfort I','Höhenwerk','AG-15-0003','AG-15-0003','Auffanggurt','Werkstatt','','2015-03-01'::date,'2025-03-01'::date,12,'Beispieldatensatz',true),
(md5('pb-demo2')::uuid,'Falldämpfer Doppelseil 1,8 m','Alpinor','FD-23-0442','FD-23-0442','Verbindungsmittel','Lager Nord','Team Dach','2023-05-10'::date,'2033-05-10'::date,12,'Beispieldatensatz',false),
(md5('pb-demo3')::uuid,'Höhensicherungsgerät 10 m','Securo','HS-22-0091','HS-22-0091','Höhensicherungsgerät','Baustelle Hafen','Team Dach','2022-08-01'::date,null::date,12,'Beispieldatensatz',false),
(md5('pb-demo4')::uuid,'Kletterhelm Vento','Alpinor','KH-25-1203','KH-25-1203','Helm','Halle 2','Jonas Weber','2025-04-02'::date,'2035-04-02'::date,12,'Beispieldatensatz',false),
(md5('pb-demo5')::uuid,'Schraubkarabiner Stahl','Securo','KA-21-0310','KA-21-0310','Karabiner','Lager Nord','','2021-03-01'::date,null::date,12,'Beispieldatensatz',false),
(md5('pb-demo6')::uuid,'Positionierungsseil 2 m','Höhenwerk','PS-19-0021','PS-19-0021','Seil','Lager Nord','','2019-08-01'::date,'2026-08-01'::date,12,'Beispieldatensatz',false),
(md5('pb-demo7')::uuid,'Abseilgerät Rescue 200','Securo','AB-24-0076','AB-24-0076','Abseil-/Rettungsgerät','Werkstatt','Mira Schulz','2024-06-01'::date,null::date,12,'Beispieldatensatz',false),
(md5('pb-demo8')::uuid,'Bandschlinge 120 cm','Alpinor','BS-26-0005','BS-26-0005','Verbindungsmittel','Halle 2','','2026-11-20'::date,'2036-11-20'::date,12,'Beispieldatensatz',false),
(md5('pb-demo9')::uuid,'Evakuierungsgerät 50 m','Securo','RG-22-0013','RG-22-0013','Abseil-/Rettungsgerät','Baustelle Hafen','Team Dach','2022-01-10'::date,null::date,12,'Beispieldatensatz',false)
on conflict (id) do nothing;

insert into public.pb_inspections (id,item_id,date,result,inspector,notes) values
(md5('pb-demo0-d0_0')::uuid,md5('pb-demo0')::uuid,'2025-03-12'::date,'pass','R. Hartmann',''),
(md5('pb-demo0-d0_1')::uuid,md5('pb-demo0')::uuid,'2026-03-14'::date,'pass','R. Hartmann',''),
(md5('pb-demo1-d1_0')::uuid,md5('pb-demo1')::uuid,'2026-03-14'::date,'pass','R. Hartmann',''),
(md5('pb-demo10-d10_0')::uuid,md5('pb-demo10')::uuid,'2024-11-28'::date,'pass','R. Hartmann',''),
(md5('pb-demo10-d10_1')::uuid,md5('pb-demo10')::uuid,'2025-12-01'::date,'pass','R. Hartmann',''),
(md5('pb-demo11-d11_0')::uuid,md5('pb-demo11')::uuid,'2025-12-28'::date,'pass','R. Hartmann',''),
(md5('pb-demo12-d12_0')::uuid,md5('pb-demo12')::uuid,'2024-03-01'::date,'pass','R. Hartmann',''),
(md5('pb-demo2-d2_0')::uuid,md5('pb-demo2')::uuid,'2024-12-18'::date,'pass','R. Hartmann',''),
(md5('pb-demo2-d2_1')::uuid,md5('pb-demo2')::uuid,'2025-12-20'::date,'monitor','R. Hartmann','Leichter Abrieb am Seilende, beobachten.'),
(md5('pb-demo3-d3_0')::uuid,md5('pb-demo3')::uuid,'2025-11-02'::date,'pass','R. Hartmann',''),
(md5('pb-demo4-d4_0')::uuid,md5('pb-demo4')::uuid,'2026-06-10'::date,'pass','R. Hartmann',''),
(md5('pb-demo5-d5_0')::uuid,md5('pb-demo5')::uuid,'2025-01-14'::date,'pass','R. Hartmann',''),
(md5('pb-demo5-d5_1')::uuid,md5('pb-demo5')::uuid,'2026-01-15'::date,'monitor','R. Hartmann','Schraubhülse geht schwer, gereinigt.'),
(md5('pb-demo6-d6_0')::uuid,md5('pb-demo6')::uuid,'2026-02-20'::date,'pass','R. Hartmann',''),
(md5('pb-demo7-d7_0')::uuid,md5('pb-demo7')::uuid,'2025-09-01'::date,'pass','R. Hartmann',''),
(md5('pb-demo7-d7_1')::uuid,md5('pb-demo7')::uuid,'2026-09-01'::date,'fail','R. Hartmann','Bremsnocken verschlissen, Gerät gesperrt.'),
(md5('pb-demo9-d9_0')::uuid,md5('pb-demo9')::uuid,'2025-02-03'::date,'pass','R. Hartmann',''),
(md5('pb-demo9-d9_1')::uuid,md5('pb-demo9')::uuid,'2026-02-01'::date,'pass','R. Hartmann','')
on conflict (id) do nothing;
