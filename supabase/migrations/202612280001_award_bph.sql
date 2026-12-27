begin;
create table if not exists kadiv_awards.changes (
  id bigint generated always as identity primary key,
  season text not null, category text not null, action text not null,
  actor uuid not null, changed_at timestamptz not null default clock_timestamp(),
  payload jsonb not null
);
alter table kadiv_awards.changes enable row level security;
revoke all on kadiv_awards.changes from public,anon,authenticated;
create index if not exists changes_lookup on kadiv_awards.changes(season,category,id desc);
-- Common agenda for both awards. Access is restricted to the two managers.
create or replace function public.award_agenda(p_season text,p_action text default 'read',p_data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path=pg_catalog,kadiv_awards,pg_temp as $$
declare
  actor uuid:=auth.uid();
  previous changes%rowtype;
  cfg jsonb;
  items jsonb;
  hits jsonb;
  absences jsonb;
  locked boolean;
  first_day date;
  last_day date;
  ids uuid[];
begin
  if actor is null or p_season is null or p_season !~ '^[0-9]{4}/[0-9]{4}$' or
    (coalesce(auth.jwt()->'app_metadata'->>'simak_role','')<>'superadmin'
     and not exists(select from roster where id=actor and role='admin'))
    then raise exception 'Hanya BPH aktif atau Super Admin.'; end if;
  if p_action is null or p_action not in ('read','save') then raise exception 'Aksi tidak dikenal.'; end if;
  perform pg_advisory_xact_lock(hashtext('award_agenda'),hashtext(p_season));
  select * into previous from changes where season=p_season and category='agenda' order by id desc limit 1;
  locked:=exists(select from rounds where season=p_season) or exists(select from member_rounds where season=p_season);
  if locked and previous.action='lock' then
    if p_action='save' then raise exception 'Agenda sudah dikunci.'; end if;
    return previous.payload||jsonb_build_object('locked',true);
  end if;
  if locked then raise exception 'Periode lama sudah dibuka. Periksa agenda lama sebelum melanjutkan.'; end if;
  cfg:=coalesce(previous.payload,jsonb_build_object('start',left(p_season,4)||'-07-01','end',right(p_season,4)||'-06-30','events','[]'::jsonb));
  if p_action='save' then
    if (p_data->>'version')::bigint is distinct from coalesce(previous.id,0) then raise exception 'Agenda berubah. Muat ulang.'; end if;
    cfg:=p_data;
  end if;
  first_day:=(cfg->>'start')::date;
  last_day:=(cfg->>'end')::date;
  if first_day is null or last_day is null or last_day<first_day or jsonb_typeof(cfg->'events') is distinct from 'array'
    then raise exception 'Periksa periode dan pilihan agenda.'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'title',title,'category',category,'date',event_date,
    'reason',case
      when lower(trim(category))='delegasi' or trim(title) ~* '^delegasi\y' then 'Delegasi terpisah'
      when lower(trim(category)) not in ('wajib','rutin','proker') then 'Kategori lain'
      when is_active is not false then 'Sesi terbuka'
      when event_date>now() then 'Belum berlangsung'
      else null end) order by event_date desc,id),'[]'::jsonb)
    into items from public.events where event_date is not null;
  select coalesce(array_agg(distinct (x->>'id')::uuid order by (x->>'id')::uuid),'{}') into ids from jsonb_array_elements(items) x
    where x->>'reason' is null and ((x->>'date')::timestamptz at time zone 'Asia/Jakarta')::date between first_day and last_day and (cfg->'events') ? (x->>'id');
  if p_action='save' then
    if cardinality(ids)<>jsonb_array_length(cfg->'events') then raise exception 'Agenda tidak tersedia atau belum ditutup. Muat ulang.'; end if;
    insert into changes(season,category,action,actor,payload) values(p_season,'agenda','save',actor,
      jsonb_build_object('start',first_day,'end',last_day,'events',ids)) returning * into previous;
  end if;
  -- Resolve duplicate scans per person/event once. Attendance wins over stale absence.
  with per_event as (
    select a.user_id,a.event_id,
      bool_or(a.verified and a.status in ('hadir','delegasi')) present,
      bool_or(a.status='alfa') absent
    from public.attendances a join roster u on u.id=a.user_id
    where a.event_id=any(ids)
    group by a.user_id,a.event_id
  ), totals as (
    select user_id,count(*) filter(where present) n,
      count(*) filter(where absent and not present) alfa
    from per_event group by user_id
  )
  select coalesce(jsonb_object_agg(user_id::text,n),'{}'::jsonb),
         coalesce(jsonb_object_agg(user_id::text,alfa),'{}'::jsonb)
    into hits,absences from totals;
  return jsonb_build_object('version',coalesce(previous.id,0),'locked',false,'start',first_day,'end',last_day,
    'events',ids,'items',items,'hits',hits,'alfa',absences,'invalid',cardinality(ids)<>jsonb_array_length(cfg->'events'),
    'updated',previous.changed_at,'editor',(select full_name from public.profiles where id=previous.actor));
end $$;
revoke all on function public.award_agenda(text,text,jsonb) from public,anon;
grant execute on function public.award_agenda(text,text,jsonb) to authenticated;

create or replace function kadiv_awards.freeze_agenda(yr text, selected jsonb, ver bigint)
returns jsonb language plpgsql security definer set search_path=pg_catalog,kadiv_awards,pg_temp as $$
declare a jsonb;
begin
  a:=public.award_agenda(yr);
  if (a->>'version')::bigint is distinct from ver or (a->>'invalid')::boolean or
     jsonb_array_length(a->'events')=0 or selected is distinct from a->'events'
    then raise exception 'Simpan pilihan agenda bersama lalu muat ulang rekap.'; end if;
  if not (a->>'locked')::boolean then
    insert into changes(season,category,action,actor,payload) values(yr,'agenda','lock',auth.uid(),a);
  end if;
  return a;
end $$;
revoke all on function kadiv_awards.freeze_agenda(text,jsonb,bigint) from public,anon,authenticated;

create or replace function public.kadiv_award(p_season text,p_action text default 'read',p_data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = pg_catalog,kadiv_awards,pg_temp
as $$
declare
  actor uuid := auth.uid();
  technical boolean:=coalesce(auth.jwt()->'app_metadata'->>'simak_role','')='superadmin';
  organizer boolean:=not technical and exists(select from roster where id=actor and role='admin');
  root boolean:=technical or organizer;
  category_key constant text:='kadiv_award';
  common jsonb;
  current_revision bigint;
  info jsonb:='{}';

  r rounds%rowtype;
  voter people%rowtype;
  target people%rowtype;
  entry record;
  ids uuid[];
  vals int[];
  cnt int;
  shortlist jsonb;
  memo text := btrim(coalesce(p_data->>'reason',''));
begin
  if actor is null or p_season is null or p_season !~ '^[0-9]{4}/[0-9]{4}$' then
    raise exception 'Sesi atau periode tidak valid.';
  end if;
  if p_action in ('open','close','publish') and not organizer then raise exception 'Khusus BPH aktif.'; end if;
  if p_action <> 'read' then
    perform pg_advisory_xact_lock(hashtext('kadiv_award'),hashtext(p_season));
  end if;
  select * into r from rounds where season=p_season;
  if p_action is null then raise exception 'Aksi tidak dikenal.'; end if;
  if root then
    select coalesce(max(id),0) into current_revision from changes where season=p_season and category=category_key;
  end if;
  if p_action in ('save','open','close','publish') then
    if not root then raise exception 'Akses ditolak.'; end if;
    if (p_data->>'revision')::bigint is distinct from current_revision then
      raise exception 'Data berubah. Muat ulang sebelum melanjutkan.';
    end if;
    if p_action='save' and (r.stage is not null or jsonb_typeof(p_data->'draft') is distinct from 'object'
       or octet_length(p_data::text)>100000) then raise exception 'Draf tidak valid atau sudah dikunci.'; end if;
    insert into changes(season,category,action,actor,payload)
      values(p_season,category_key,p_action,actor,p_data-'revision') returning id into current_revision;
  end if;
  if root then
    info:=jsonb_build_object('organizer',organizer,'revision',current_revision,
      'draftData',(select payload->'draft' from changes where season=p_season and category=category_key and action='save' order by id desc limit 1),
      'history',(select jsonb_agg(jsonb_build_object('name',coalesce(p.full_name,'Super Admin'),'time',c.changed_at,'action',c.action) order by c.id desc)
        from changes c left join public.profiles p on p.id=c.actor where c.season=p_season and c.category=category_key));
  end if;
  if p_action='open' then
    if r.stage is not null then raise exception 'Periode ini sudah dikunci.'; end if;
    if jsonb_array_length(p_data->'rubric') is distinct from 16 or
      (select sum((x->>'weight')::numeric) from jsonb_array_elements(p_data->'rubric') x) is distinct from 100 or
      exists(select from jsonb_array_elements(p_data->'rubric') x where
        coalesce(x->>'weight','') !~ '^[1-9][0-9]?$' or
        length(btrim(coalesce(x->>'label',''))) not between 3 and 100)
      then raise exception 'Isi 16 indikator dan bobot positif dengan total 100.'; end if;
    common:=freeze_agenda(p_season,p_data->'agenda',(p_data->>'agendaVersion')::bigint);
    if p_data->'attendance' is distinct from common->'hits' then
      raise exception 'Presensi berubah. Muat ulang agenda dan periksa rekap.'; end if;
    ids:=array(select value::uuid from jsonb_array_elements_text(common->'events'));
    insert into rounds(season,stage,rubric,agenda,opened_by)
      values(p_season,'open',p_data->'rubric',ids,actor);
    insert into people(season,person,name,division,kind,present)
      select p_season,p.id,p.full_name,p.division,p.role,
        coalesce((common->'hits'->>p.id::text)::int,0)
      from roster p;
    if not exists(select from people where season=p_season and kind='admin') or
       not exists(select from people where season=p_season and kind='kadiv')
      then raise exception 'Diperlukan akun BPH dan Kadiv aktif.'; end if;
    for entry in select * from people where season=p_season and kind='kadiv' loop
      if not exists(select from people where season=p_season and division=entry.division and kind='member')
        then raise exception 'Belum ada anggota aktif di %.',entry.division; end if;
      vals := array(select value::int from jsonb_array_elements_text(p_data->'work'->(entry.person::text)));
      if cardinality(vals)<>4 or array_position(vals,null) is not null or vals[1]<1
        or least(vals[2],vals[3],vals[4])<0 or vals[2]>vals[1] or greatest(vals[3],vals[4])>vals[2]
        then raise exception 'Periksa target dan realisasi program kerja %.',entry.division; end if;
      update people set work=vals where season=p_season and person=entry.person;
    end loop;
  elsif p_action='submit' then
    if r.stage is distinct from 'open' or not exists(select from roster where id=actor) or technical then raise exception 'Penilaian tidak tersedia.'; end if;
    select * into voter from people where season=p_season and person=actor;
    select * into target from people where season=p_season and person=(p_data->>'candidate')::uuid and kind='kadiv';
    if voter.person is null or target.person is null or actor=target.person or
      not(voter.kind='admin' or (voter.kind='member' and voter.division=target.division))
      then raise exception 'Anda tidak berhak menilai Kadiv ini.'; end if;
    cnt := case voter.kind when 'admin' then 6 else 5 end;
    vals := array(select value::int from jsonb_array_elements_text(p_data->'scores'));
    if cardinality(vals)<>cnt or exists(select from unnest(vals) x where x is null or x not between 1 and 5)
      then raise exception 'Beri nilai 1–5 pada setiap indikator.'; end if;
    if (1=any(vals) or 5=any(vals)) and length(memo)<5 then raise exception 'Sertakan alasan untuk skor 1 atau 5.'; end if;
    if length(memo)>1000 then raise exception 'Catatan maksimal 1000 karakter.'; end if;
    insert into ballots(season,candidate,reviewer,scores,reason) values(p_season,target.person,actor,vals,memo)
      on conflict do nothing;
    if not found then raise exception 'Penilaian sudah dikirim.'; end if;
  elsif p_action='close' then
    if r.stage is distinct from 'open' or exists(select from results where season=p_season and not ready)
      then raise exception 'Setiap divisi perlu 80%% anggota dan semua penilai BPH.'; end if;
    update rounds set stage='closed',closed_at=now() where season=p_season;
  elsif p_action='publish' then
    if r.stage is distinct from 'closed' or not exists(select from results
      where season=p_season and position=1 and person=(p_data->>'candidate')::uuid)
      then raise exception 'Pemenang harus berada di peringkat pertama.'; end if;
    if (select count(*) from results where season=p_season and position=1)>1 and length(memo)<5
      then raise exception 'Catat hasil musyawarah BPH untuk nilai seri.'; end if;
    update rounds set stage='published',winner=(p_data->>'candidate')::uuid,
      decision=memo,published_at=now(),published_by=actor where season=p_season;
  elsif p_action not in ('read','save') then raise exception 'Aksi tidak dikenal.';
  end if;

  select * into r from rounds where season=p_season;
  if r.stage is null then
    if not root then return jsonb_build_object('stage','draft'); end if;
    return info || jsonb_build_object('stage','draft','root',true,
      'admins',(select count(*) from roster where role='admin'),
      'heads',(select jsonb_agg(jsonb_build_object('person',p.id,'name',p.full_name,'division',p.division,
        'members',(select count(*) from roster m where m.role='member' and m.division=p.division)) order by p.division)
        from roster p where p.role='kadiv'));
  end if;
  select * into voter from people where season=p_season and person=actor;
  select jsonb_agg(jsonb_build_object('person',x.person,'name',x.name,'division',x.division,
    'submitted',exists(select from ballots s where s.season=p_season and s.candidate=x.person and s.reviewer=actor))
    || case when root then jsonb_build_object('members',x.members,'minimum',x.minimum,'received',x.n_member,
        'admins',x.admins,'bphReceived',x.n_admin,'ready',x.ready) else '{}'::jsonb end
    || case when root and r.stage<>'open' then jsonb_build_object('parts',array[x.performance,x.bph,x.team,x.personal],
        'total',x.total,'rank',x.position) else '{}'::jsonb end
    order by case when r.stage<>'open' then x.position end,x.division)
    into shortlist from results x where x.season=p_season and
      (root or (r.stage='open' and (voter.kind='admin' or (voter.kind='member' and voter.division=x.division))));
  return info || jsonb_build_object('stage',r.stage,'root',root,'kind',voter.kind,'rubric',r.rubric,'heads',shortlist,
    'sessions',cardinality(r.agenda),'winner',(select name||' · '||division from people where season=p_season and person=r.winner));
end $$;

create or replace function public.active_member_award(p_season text,p_action text default 'read',p_data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path=pg_catalog,kadiv_awards,pg_temp
as $$
declare
  actor uuid:=auth.uid();
  technical boolean:=coalesce(auth.jwt()->'app_metadata'->>'simak_role','')='superadmin';
  organizer boolean:=not technical and exists(select from roster where id=actor and role='admin');
  root boolean:=technical or organizer;
  category_key constant text:='active_member_award';
  common jsonb;
  current_revision bigint;
  info jsonb:='{}';

  r member_rounds%rowtype;
  reviewer_role text;
  reviewer_division text;
  roster_row record;
  vals int[];
  candidate_id uuid;
  memo text:=btrim(coalesce(p_data->>'reason',''));
  settings jsonb:=p_data->'settings';
  sessions int;
  shortlist jsonb;
begin
  if actor is null or p_season is null or p_season !~ '^[0-9]{4}/[0-9]{4}$' then raise exception 'Sesi atau periode tidak valid.'; end if;
  if p_action in ('open','close','publish') and not organizer then raise exception 'Khusus BPH aktif.'; end if;
  if p_action<>'read' then perform pg_advisory_xact_lock(hashtext('member_award'),hashtext(p_season)); end if;
  select * into r from member_rounds where season=p_season;
  if p_action is null then raise exception 'Aksi tidak dikenal.'; end if;
  if root then
    select coalesce(max(id),0) into current_revision from changes where season=p_season and category=category_key;
  end if;
  if p_action in ('save','open','close','publish') then
    if not root then raise exception 'Akses ditolak.'; end if;
    if (p_data->>'revision')::bigint is distinct from current_revision then
      raise exception 'Data berubah. Muat ulang sebelum melanjutkan.';
    end if;
    if p_action='save' and (r.stage is not null or jsonb_typeof(p_data->'draft') is distinct from 'object'
       or octet_length(p_data::text)>100000) then raise exception 'Draf tidak valid atau sudah dikunci.'; end if;
    insert into changes(season,category,action,actor,payload)
      values(p_season,category_key,p_action,actor,p_data-'revision') returning id into current_revision;
  end if;
  if root then
    info:=jsonb_build_object('organizer',organizer,'revision',current_revision,
      'draftData',(select payload->'draft' from changes where season=p_season and category=category_key and action='save' order by id desc limit 1),
      'history',(select jsonb_agg(jsonb_build_object('name',coalesce(p.full_name,'Super Admin'),'time',c.changed_at,'action',c.action) order by c.id desc)
        from changes c left join public.profiles p on p.id=c.actor where c.season=p_season and c.category=category_key));
  end if;
  if p_action='open' then
    if r.stage is not null then raise exception 'Putaran sudah dibuka.'; end if;
    common:=freeze_agenda(p_season,settings->'events',(p_data->>'agendaVersion')::bigint);
    if settings->>'start' is distinct from common->>'start' or settings->>'end' is distinct from common->>'end'
      then raise exception 'Periode harus mengikuti agenda bersama.'; end if;
    sessions:=jsonb_array_length(settings->'events');
    if coalesce(sessions,0)<1 or sessions<>(select count(distinct value) from jsonb_array_elements_text(settings->'events'))
      or coalesce(settings->>'activityTarget','') !~ '^[1-9][0-9]{0,4}$'
      or coalesce(settings->>'delegationTarget','') !~ '^[1-9][0-9]{0,4}$'
      or (settings->>'start')::date is null or (settings->>'end')::date is null
      or (settings->>'start')::date>(settings->>'end')::date
      then raise exception 'Periksa periode, agenda dan target.'; end if;
    insert into member_rounds(season,stage,settings,opened_by) values(p_season,'open',settings,actor);
    insert into member_people(season,person,name,division,kind)
      select p_season,id,full_name,division,role from roster;
    if not exists(select from member_people where season=p_season and kind='admin') or
       not exists(select from member_people where season=p_season and kind='member')
       then raise exception 'Diperlukan anggota dan BPH aktif.'; end if;
    for roster_row in select * from member_people where season=p_season and kind='member' loop
      if (select count(*) from member_people where season=p_season and kind='kadiv' and division=roster_row.division)<>1
        then raise exception 'Periksa Kadiv untuk %.',roster_row.division; end if;
      vals:=array(select value::int from jsonb_array_elements_text(p_data->'metrics'->(roster_row.person::text)));
      if vals[1] is distinct from coalesce((common->'hits'->>roster_row.person::text)::int,0)
         or vals[4] is distinct from coalesce((common->'alfa'->>roster_row.person::text)::int,0) then
        raise exception 'Presensi berubah. Muat ulang agenda dan periksa rekap.'; end if;
      if cardinality(vals)<>4 or exists(select from unnest(vals) x where x is null or x<0)
        or vals[1]+vals[4]>sessions then raise exception 'Data SIMAK tidak lengkap. Muat ulang rekap.'; end if;
      update member_people set metrics=vals where season=p_season and person=roster_row.person;
    end loop;
  elsif p_action='submit' then
    candidate_id:=(p_data->>'candidate')::uuid;
    if r.stage is distinct from 'open' or not exists(select from roster where id=actor) or technical or not exists(
      select from member_people a join member_people m using(season)
      where a.season=p_season and a.person=actor and m.person=candidate_id and m.kind='member'
      and (a.kind='admin' or (a.kind='kadiv' and a.division=m.division))
    ) then raise exception 'Penilaian tidak diizinkan.'; end if;
    vals:=array(select value::int from jsonb_array_elements_text(p_data->'scores'));
    if cardinality(vals)<>6 or exists(select from unnest(vals) x where x is null or x not between 1 and 5)
      then raise exception 'Lengkapi enam nilai 1–5.'; end if;
    if (1=any(vals) or 5=any(vals)) and length(memo)<5 then raise exception 'Sertakan alasan untuk nilai 1 atau 5.'; end if;
    if length(memo)>1000 then raise exception 'Catatan maksimal 1000 karakter.'; end if;
    insert into member_ballots(season,candidate,reviewer,scores,reason)
      values(p_season,candidate_id,actor,vals,memo) on conflict do nothing;
    if not found then raise exception 'Penilaian sudah dikirim.'; end if;
  elsif p_action='close' then
    if r.stage is distinct from 'open' or exists(select from member_results where season=p_season and not ready)
      then raise exception 'Tunggu semua nilai BPH dan Kadiv.'; end if;
    update member_rounds set stage='closed',closed_at=now() where season=p_season;
  elsif p_action='publish' then
    candidate_id:=(p_data->>'candidate')::uuid;
    if r.stage is distinct from 'closed' or not exists(select from member_results where season=p_season and person=candidate_id and position=1)
      then raise exception 'Pilih kandidat peringkat pertama.'; end if;
    if (select count(*) from member_results where season=p_season and position=1)>1 and length(memo)<5
      then raise exception 'Catat hasil musyawarah BPH.'; end if;
    update member_rounds set stage='published',winner=candidate_id,decision=memo,published_by=actor,published_at=now() where season=p_season;
  elsif p_action not in ('read','save') then raise exception 'Aksi tidak dikenal.';
  end if;

  select * into r from member_rounds where season=p_season;
  if r.stage is null then
    if not root then return jsonb_build_object('stage','draft'); end if;
    return info || jsonb_build_object('stage','draft','root',true,'members',(
      select jsonb_agg(jsonb_build_object('person',u.id,'name',u.full_name,'division',u.division,'npm',coalesce(nullif(to_jsonb(p)->>'npm',''),to_jsonb(p)->>'nim')) order by u.division,u.full_name)
      from roster u join public.profiles p on u.id=p.id where u.role='member'));
  end if;
  select kind,division into reviewer_role,reviewer_division from member_people where season=p_season and person=actor;
  select jsonb_agg(jsonb_build_object('person',x.person,'name',x.name,'division',x.division,
      'submitted',exists(select from member_ballots s where s.season=p_season and s.candidate=x.person and s.reviewer=actor))
    || case when root then jsonb_build_object('received',x.n,'expected',x.expected,'ready',x.ready) else '{}'::jsonb end
    || case when root and r.stage<>'open' then jsonb_build_object('rank',x.position,'total',x.total,
      'parts',array[x.attendance,x.activity,x.delegation,x.manual],'alfa',x.metrics[4]) else '{}'::jsonb end
    order by case when r.stage<>'open' then x.position end,x.division,x.name)
    into shortlist from member_results x where x.season=p_season and
    (root or (r.stage='open' and (reviewer_role='admin' or (reviewer_role='kadiv' and reviewer_division=x.division))));
  return info || jsonb_build_object('stage',r.stage,'root',root,'members',shortlist,
    'activityTarget',r.settings->'activityTarget','delegationTarget',r.settings->'delegationTarget',
    'start',r.settings->'start','end',r.settings->'end','sessions',jsonb_array_length(r.settings->'events'),
    'winner',(select name||' · '||division from member_people where season=p_season and person=r.winner));
end $$;

commit;
