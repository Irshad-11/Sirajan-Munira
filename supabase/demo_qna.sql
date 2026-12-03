-- Optional demo data for QnA. Run AFTER migrations/20261203_qna.sql. Safe to run once; delete the rows later from /qna/manage.
insert into qna_topics (slug, name, sort_order) values ('demo-aqidah','আকিদা',1),('demo-fiqh','ফিকহ',2) on conflict (slug) do nothing;
insert into qna_tags (slug, name) values ('demo-history','ইতিহাস'),('demo-hadith','হাদিস') on conflict (slug) do nothing;
insert into qna_people (slug, name, designation, ferka, bio) values
 ('demo-researcher','ডেমো গবেষক','গবেষক ও লেখক','ধারা ক','এটি একটি ডেমো প্রোফাইল। Manage পাতা থেকে বদলান।'),
 ('demo-teacher','ডেমো শিক্ষক','মাদ্রাসা শিক্ষক','ধারা খ','এটি একটি ডেমো প্রোফাইল।') on conflict (slug) do nothing;

do $$
declare q1 uuid; a1 uuid; q2 uuid; r uuid; t uuid;
begin
  if exists (select 1 from qna_questions where title like 'ডেমো প্রশ্ন:%') then return; end if;
  select id into r from qna_people where slug = 'demo-researcher';
  select id into t from qna_topics where slug = 'demo-aqidah';
  insert into qna_questions (title, description, topic_id, tag_ids, search_text, pinned, asked_to)
  values ('ডেমো প্রশ্ন: একটি প্রশ্নের পর ফলো-আপ প্রশ্ন কীভাবে দেখায়?',
    '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"প্রশ্নের প্রেক্ষাপট এখানে লেখা হয়। এরপর উত্তর, আর উত্তরের নিচে সেই ব্যক্তির উদ্দেশে করা ফলো-আপ।"}]}]}'::jsonb,
    t, array(select id from qna_tags where slug='demo-history'), 'ডেমো প্রশ্ন ফলো-আপ', true, array[r])
  returning id into q1;
  insert into qna_answers (question_id, person_id, content, search_text, meta)
  values (q1, r, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"ডেমো উত্তর: ফলো-আপ প্রশ্ন এই উত্তরের নিচে চেইন হয়ে দেখা যায়।"}]}]}'::jsonb, 'ডেমো উত্তর', '{"designation":"গবেষক ও লেখক","ferka":"ধারা ক","medium":"Live session"}'::jsonb)
  returning id into a1;
  insert into qna_questions (title, search_text, parent_id, parent_answer_id, asked_to, is_main, topic_id)
  values ('ডেমো ফলো-আপ: এটি আলাদা প্রশ্ন হিসেবেও তালিকায় রাখা যায়?', 'ডেমো ফলো-আপ', q1, a1, array[r], false, t)
  returning id into q2;
end $$;
