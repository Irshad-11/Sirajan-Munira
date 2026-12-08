// Concept lexicon for meaning-based retrieval (used by semantic.js).
// Each concept: `terms` name the topic (Bengali spellings, English, transliterations); `cues` are words that
// describe it without naming it (e.g. an event told in the reader's own words). A query that names a concept,
// or uses two of its cues, also searches for all of its terms.
// `related` topics are searched too, at half weight (Ghadir → the verses linked to it).
// The admin can add more groups without a deploy: site_settings key "ai_concepts" =
//   [{"id":"x","label":"…","terms":["…"],"cues":["…"]}]  (cues optional)

export const CONCEPTS = [
  // ---- Ahl al-Bayt: events and hadiths ----
  { id: 'ghadir', related: ['tabligh', 'ikmal'], label: 'গাদীরে খুম (Ghadir Khumm)', terms: ['গাদীর', 'গাদির', 'গদীর', 'গাদীরে খুম', 'খুম', 'ghadir', 'ghadeer', 'khumm', 'khum', 'ghadir khumm'], cues: ['বিদায় হজ', 'বিদায় হজ্জ', 'হজ থেকে ফেরা', 'ফেরার পথে', 'থামালেন', 'জলাশয়', 'মাওলা', 'যার মাওলা', 'অভিভাবক', 'farewell pilgrimage', 'mawla', 'whoever i am master', 'pond', 'returning from hajj'] },
  { id: 'kisa', related: ['tathir'], label: 'হাদিসে কিসা / চাদরের হাদিস', terms: ['কিসা', 'হাদিসে কিসা', 'চাদরের হাদিস', 'চাদর', 'আহলুল কিসা', 'kisa', 'kisaa', 'cloak', 'mantle'], cues: ['চাদর', 'চাদরের নিচে', 'কালো নকশা', 'পবিত্রতা', 'পবিত্রতার আয়াত', 'অপবিত্রতা', 'আলী ফাতিমা হাসান হুসাইন', 'under the cloak', 'blanket'] },
  { id: 'tathir', related: ['kisa'], label: 'আয়াতে তাতহীর (পবিত্রতার আয়াত, আহযাব ৩৩)', terms: ['তাতহীর', 'আয়াতে তাতহীর', 'পবিত্রতার আয়াত', 'আহযাব ৩৩', 'tathir', 'tatheer', 'verse of purification', 'ahzab 33'], cues: ['অপবিত্রতা দূর', 'সম্পূর্ণরূপে পবিত্র', 'নবী পরিবার', 'রিজস', 'purify you', 'remove impurity'] },
  { id: 'thaqalayn', label: 'হাদিসে সাকালাইন (দুটি ভারী বস্তু)', terms: ['সাকালাইন', 'সাকলাইন', 'হাদিসে সাকালাইন', 'দুটি ভারী', 'দুই ভারী', 'ভারী বস্তু', 'thaqalayn', 'thaqalain', 'two weighty things', 'two heavy things'], cues: ['কিতাব ও পরিবার', 'আল্লাহর কিতাব', 'আমার পরিবার', 'হাউজে কাওসার', 'আলাদা হবে না', 'রেখে যাচ্ছি', 'quran and my family', 'will not separate', 'pond of kawthar'] },
  { id: 'safina', label: 'নূহের নৌকার উপমা (হাদিসে সাফিনা)', terms: ['সাফিনা', 'হাদিসে সাফিনা', 'নূহের নৌকা', 'নুহের নৌকা', 'নৌকা', 'safina', 'ark of noah', 'noah ark'], cues: ['রক্ষা পেল', 'ডুবে গেল', 'যে উঠল', 'পিছিয়ে রইল', 'saved', 'drowned'] },
  { id: 'mubahala', label: 'মুবাহালা (আলে ইমরান ৬১)', terms: ['মুবাহালা', 'মুবাহিলা', 'আয়াতে মুবাহালা', 'mubahala', 'mubahila', 'imprecation', 'al imran 61'], cues: ['নাজরান', 'খ্রিস্টান প্রতিনিধি', 'খ্রিষ্টান', 'আনফুসানা', 'আমাদের সন্তানদের', 'আমাদের নারীদের', 'অভিশাপ', 'najran', 'christians', 'our sons', 'our women', 'curse'] },
  { id: 'manzila', label: 'হাদিসে মানযিলা (হারুন–মুসা)', terms: ['মানযিলা', 'মানজিলা', 'হাদিসে মানযিলা', 'হারুন', 'manzila', 'manzilah', 'aaron', 'harun', 'haroon'], cues: ['মুসার কাছে', 'মুসা', 'তাবুক', 'মদিনায় রেখে', 'আমার পরে কোনো নবী নেই', 'moses', 'tabuk', 'no prophet after me'] },
  { id: 'khaybar', label: 'খায়বারের পতাকা', terms: ['খায়বার', 'খাইবার', 'খয়বর', 'khaybar', 'khaibar'], cues: ['পতাকা', 'দুর্গ', 'জয়', 'কাল আমি পতাকা দেব', 'ভালোবাসে এবং', 'flag', 'banner', 'fortress', 'conquest'] },
  { id: 'madina_ilm', label: 'জ্ঞানের নগরী ও তার দরজা', terms: ['জ্ঞানের নগরী', 'জ্ঞানের শহর', 'মদিনাতুল ইলম', 'city of knowledge', 'gate of knowledge'], cues: ['দরজা', 'জ্ঞান', 'নগরী', 'ইলম', 'gate', 'knowledge'] },
  { id: 'fatima', label: 'ফাতিমা (রা.)', terms: ['ফাতিমা', 'ফাতেমা', 'ফাতিমাতুয যাহরা', 'যাহরা', 'fatima', 'fatimah', 'fatema', 'zahra'], cues: ['নবী কন্যা', 'জান্নাতের নারীদের নেত্রী', 'নারীদের সর্দার', 'daughter of the prophet', 'leader of the women'] },
  { id: 'hasanayn', label: 'হাসান ও হুসাইন', terms: ['হাসানাইন', 'হাসান ও হুসাইন', 'hasanayn', 'hasan and husayn'], cues: ['জান্নাতের যুবকদের', 'যুবকদের সর্দার', 'নবীর নাতি', 'দুই নাতি', 'grandsons', 'youth of paradise'] },
  { id: 'hasan', label: 'ইমাম হাসান', terms: ['হাসান', 'hasan', 'hassan', 'imam hasan'], cues: [] },
  { id: 'husayn', label: 'ইমাম হুসাইন', terms: ['হুসাইন', 'হোসেন', 'হুসেইন', 'husayn', 'hussain', 'husain', 'hussein', 'imam husayn'], cues: [] },
  { id: 'ali', label: 'আলী (রা.)', terms: ['আলী', 'আলি', 'হযরত আলী', 'আলী ইবনে আবু তালিব', 'ali', 'imam ali', 'ali ibn abi talib'], cues: ['আবু তালিবের ছেলে', 'আমীরুল মুমিনীন', 'হায়দার', 'murtaza', 'haidar'] },
  { id: 'ahlulbayt', related: ['mawadda', 'ali', 'fatima', 'hasanayn', 'hasan', 'husayn'], label: 'আহলে বাইত (নবী পরিবার)', terms: ['আহলে বাইত', 'আহলুল বাইত', 'আহলেবাইত', 'নবী পরিবার', 'নবীর পরিবার', 'রাসূলের পরিবার', 'আলে মুহাম্মদ', 'ahl al-bayt', 'ahlul bayt', 'ahlulbayt', 'household of the prophet', 'family of the prophet'], cues: ['পরিবার', 'বংশধর', 'ইতরাত', 'family', 'progeny', 'itrah'] },
  { id: 'mawadda', label: 'নিকটাত্মীয়দের ভালোবাসা (শূরা ২৩)', terms: ['মাওয়াদ্দাত', 'মাওয়াদ্দা', 'কুরবা', 'আয়াতে মাওয়াদ্দাত', 'শূরা ২৩', 'mawadda', 'mawaddah', 'qurba', 'love of kin'], cues: ['নিকটাত্মীয়', 'প্রতিদান চাই না', 'ভালোবাসা ছাড়া', 'relatives', 'no reward'] },
  { id: 'wilayah', label: 'বেলায়েতের আয়াত (রুকু অবস্থায় দান)', terms: ['বেলায়েত', 'বিলায়াত', 'ওয়ালী', 'আয়াতে বেলায়েত', 'মায়িদা ৫৫', 'wilayah', 'wilayat', 'wali', 'maida 55'], cues: ['রুকু অবস্থায়', 'আংটি', 'ভিক্ষুক', 'যাকাত দেয়', 'অভিভাবক', 'ring', 'bowing', 'beggar', 'guardian'] },
  { id: 'tabligh', related: ['ghadir'], label: 'তাবলীগের আয়াত (মায়িদা ৬৭)', terms: ['তাবলীগ', 'আয়াতে তাবলীগ', 'মায়িদা ৬৭', 'tabligh', 'balligh', 'maida 67'], cues: ['পৌঁছে দিন', 'যা নাযিল হয়েছে', 'proclaim', 'convey'] },
  { id: 'ikmal', related: ['ghadir'], label: 'দ্বীন পূর্ণ হওয়ার আয়াত (মায়িদা ৩)', terms: ['ইকমাল', 'দ্বীন পূর্ণ', 'আয়াতে ইকমাল', 'ikmal', 'perfected your religion', 'maida 3'], cues: ['পূর্ণ করলাম', 'আজ আমি', 'নিয়ামত সম্পূর্ণ', 'completed', 'perfected'] },
  { id: 'dahr', label: 'সূরা দাহর / ইনসান (ইতআম)', terms: ['সূরা দাহর', 'সূরা ইনসান', 'দাহর', 'ইনসান', 'hal ata', 'dahr', 'insan'], cues: ['মানত', 'তিন দিন রোজা', 'মিসকিন', 'এতিম', 'বন্দি', 'ইফতারের খাবার', 'vow', 'orphan', 'captive', 'feeding'] },
  { id: 'salawat', label: 'দরুদ (সালাওয়াত)', terms: ['দরুদ', 'দুরুদ', 'সালাওয়াত', 'সালাত আলান নবী', 'দরুদে ইবরাহীম', 'salawat', 'durood', 'darood', 'blessings on the prophet'], cues: ['রহমত বর্ষণ', 'মুহাম্মদের পরিবার', 'আলে মুহাম্মদ', 'send blessings'] },
  { id: 'karbala', related: ['husayn'], label: 'কারবালা ও আশুরা', terms: ['কারবালা', 'আশুরা', 'আশুরার', 'karbala', 'kerbala', 'ashura', 'ashoora'], cues: ['মুহাররম', 'দশ তারিখ', 'শাহাদাত', 'শহীদ', 'হত্যা', 'ইয়াজিদ', 'ফোরাত', 'ইরাক', 'ইরাকের মাটি', 'পানি বন্ধ', 'হুসাইন', 'muharram', 'martyrdom', 'martyred', 'killed', 'killing', 'murder', 'yazid', 'euphrates', 'iraq', 'husayn', 'hussain'] },
  { id: 'yazid', label: 'ইয়াজিদ ও উমাইয়া শাসন', terms: ['ইয়াজিদ', 'ইয়াযিদ', 'এজিদ', 'উমাইয়া', 'বনু উমাইয়া', 'উবাইদুল্লাহ ইবনে যিয়াদ', 'yazid', 'umayyad', 'banu umayya', 'ibn ziyad'], cues: ['শাসক', 'বাহিনী', 'গভর্নর', 'কটূক্তি', 'গালমন্দ', 'ruler', 'army', 'governor', 'cursing'] },
  { id: 'fadak', label: 'ফাদাক', terms: ['ফাদাক', 'ফিদাক', 'fadak'], cues: ['বাগান', 'উত্তরাধিকার', 'মিরাস', 'দাবি', 'inheritance', 'garden', 'claim'] },
  { id: 'siffin', label: 'সিফফিন ও সালিশ', terms: ['সিফফিন', 'সিফ্ফিন', 'সালিশ', 'তাহকীম', 'siffin', 'arbitration', 'tahkim'], cues: ['মুয়াবিয়া', 'বর্শার মাথায় কুরআন', 'যুদ্ধ', 'muawiya', 'mu awiya', 'battle'] },
  { id: 'ammar', label: 'আম্মার ইবনে ইয়াসির', terms: ['আম্মার', 'আম্মার ইবনে ইয়াসির', 'ammar', 'ammar ibn yasir'], cues: ['বিদ্রোহী দল', 'rebellious group', 'baghiya'] },
  { id: 'hasan_treaty', label: 'ইমাম হাসানের সন্ধি', terms: ['সন্ধি', 'হাসানের সন্ধি', 'সুলহ', 'peace treaty', 'sulh'], cues: ['রক্তপাত', 'মীমাংসা', 'দুই দলের', 'শর্ত', 'bloodshed', 'reconcile'] },
  { id: 'love_hate_ali', label: 'আলীকে ভালোবাসা / বিদ্বেষ', terms: ['মুনাফিক', 'নিফাক', 'বিদ্বেষ', 'hypocrite', 'hypocrisy', 'hatred of ali'], cues: ['ভালোবাসবে না', 'ঘৃণা', 'মুমিন ছাড়া', 'love', 'hate', 'believer'] },
  { id: 'caliphate', label: 'খিলাফত / ইমামত', terms: ['খিলাফত', 'খলিফা', 'খলীফা', 'ইমামত', 'উত্তরসূরি', 'caliph', 'caliphate', 'khilafah', 'imamate', 'successor'], cues: ['ইমাম', 'নেতৃত্ব', 'স্থলাভিষিক্ত', 'leadership', 'succession'] },
  // ---- general Islamic vocabulary ----
  { id: 'salat', label: 'নামাজ / সালাত', terms: ['নামাজ', 'নামায', 'সালাত', 'সলাত', 'prayer', 'salah', 'salat', 'namaz'], cues: ['ওয়াক্ত', 'রুকু', 'সিজদা', 'ওজু', 'রাকাত'] },
  { id: 'sawm', label: 'রোজা / সাওম', terms: ['রোজা', 'রোযা', 'সাওম', 'সিয়াম', 'রোজাদার', 'fasting', 'fast', 'sawm', 'siyam', 'roza'], cues: ['ইফতার', 'সাহরি', 'রমজান', 'iftar', 'ramadan'] },
  { id: 'zakat', label: 'যাকাত', terms: ['যাকাত', 'জাকাত', 'zakat', 'zakah', 'alms'], cues: ['দরিদ্র', 'অভাবী', 'হকদার', 'poor', 'needy'] },
  { id: 'dua', label: 'দোয়া', terms: ['দোয়া', 'দুআ', 'দোআ', 'দু\'আ', 'মুনাজাত', 'dua', 'supplication', 'prayer request'], cues: ['কবুল', 'ফিরিয়ে দেওয়া হয় না', 'accepted'] },
  { id: 'ilm', label: 'ইলম / জ্ঞান', terms: ['ইলম', 'এলেম', 'জ্ঞান', 'ইল্ম', 'knowledge', 'ilm', 'learning'], cues: ['জ্ঞানের সন্ধানে', 'শিক্ষা', 'seeking knowledge'] },
  { id: 'hajj', label: 'হজ', terms: ['হজ', 'হজ্জ', 'হাজ্জ', 'hajj', 'pilgrimage'], cues: ['মক্কা', 'কাবা', 'ইহরাম', 'mecca', 'kaaba'] },
  { id: 'quran', label: 'কুরআন / আয়াত / তাফসীর', terms: ['কুরআন', 'কোরআন', 'আয়াত', 'আয়াতের', 'তাফসীর', 'শানে নুযুল', 'quran', 'koran', 'verse', 'ayah', 'tafsir', 'exegesis'], cues: ['সূরা', 'নাযিল', 'surah', 'revealed'] },
  { id: 'hadith', label: 'হাদিস', terms: ['হাদিস', 'হাদীস', 'হাদীছ', 'রেওয়ায়েত', 'বর্ণনা', 'hadith', 'hadeeth', 'narration', 'report'], cues: ['সনদ', 'বর্ণনাকারী', 'সহীহ', 'isnad', 'narrator', 'sahih'] },
  { id: 'prophet', label: 'নবী ﷺ', terms: ['নবী', 'নবি', 'রাসূল', 'রাসুল', 'রসুল', 'রাসূলুল্লাহ', 'মুহাম্মদ', 'prophet', 'messenger', 'muhammad', 'rasul'], cues: [] },
  { id: 'sahaba', label: 'সাহাবি', terms: ['সাহাবি', 'সাহাবী', 'সাহাবা', 'সাহাবিরা', 'companion', 'companions', 'sahaba', 'sahabi'], cues: [] },
  { id: 'jannah', label: 'জান্নাত', terms: ['জান্নাত', 'বেহেশত', 'paradise', 'jannah', 'heaven'], cues: [] },
  { id: 'iman', label: 'ঈমান', terms: ['ঈমান', 'ইমান', 'বিশ্বাস', 'মুমিন', 'iman', 'faith', 'belief', 'believer'], cues: [] },
  { id: 'afzal', label: 'শ্রেষ্ঠ / উত্তম', terms: ['আফজাল', 'শ্রেষ্ঠ', 'সর্বোত্তম', 'সবচেয়ে উত্তম', 'উত্তম', 'ফজিলত', 'ফযিলত', 'মর্যাদা', 'best', 'virtue', 'virtues', 'merit', 'excellence', 'fadail', 'fazail'], cues: ['সবচেয়ে ভালো', 'greatest'] },
  // ---- English ↔ Bengali bridge for common words (so English questions reach Bengali text) ----
  ...[
    ['kill', 'killed', 'killing', 'murder', 'murdered', 'slain', 'হত্যা', 'খুন', 'নিহত'], ['martyr', 'martyrs', 'martyrdom', 'শহীদ', 'শাহাদাত'], ['cry', 'cried', 'weep', 'wept', 'tears', 'কান্না', 'কাঁদলেন', 'কাঁদতে'],
    ['love', 'loved', 'loves', 'ভালোবাসা', 'ভালোবাসে', 'ভালোবাসি', 'ভালোবাসো', 'ভালোবাসবে', 'ভালোবাসেন', 'মহব্বত'], ['hate', 'hatred', 'enmity', 'ঘৃণা', 'বিদ্বেষ', 'শত্রুতা'], ['daughter', 'কন্যা', 'মেয়ে'], ['son', 'sons', 'ছেলে', 'পুত্র', 'সন্তান'],
    ['wife', 'স্ত্রী'], ['grandson', 'grandsons', 'নাতি'], ['family', 'পরিবার'], ['verse', 'verses', 'ayah', 'আয়াত'], ['revealed', 'revelation', 'নাযিল', 'অবতীর্ণ', 'ওহী'],
    ['war', 'battle', 'fight', 'যুদ্ধ', 'লড়াই'], ['flag', 'banner', 'পতাকা'], ['door', 'gate', 'দরজা'], ['city', 'নগরী', 'শহর'], ['water', 'পানি'], ['river', 'নদী'],
    ['inheritance', 'inherit', 'উত্তরাধিকার', 'মিরাস'], ['garden', 'orchard', 'বাগান'], ['treaty', 'peace', 'সন্ধি', 'শান্তি'], ['ring', 'আংটি'], ['beggar', 'ভিক্ষুক'],
    ['leader', 'chief', 'master', 'নেতা', 'সর্দার', 'নেত্রী'], ['women', 'woman', 'নারী', 'মহিলা'], ['youth', 'young', 'যুবক'], ['prophethood', 'নবুয়ত'], ['letter', 'letters', 'চিঠি'],
    ['sermon', 'speech', 'khutba', 'ভাষণ', 'খুতবা'], ['pilgrimage', 'হজ'], ['death', 'died', 'মৃত্যু', 'ইন্তেকাল', 'ওফাত'], ['birth', 'born', 'জন্ম'], ['dream', 'স্বপ্ন'],
    ['sin', 'sins', 'গুনাহ', 'পাপ'], ['forgiveness', 'forgive', 'ক্ষমা', 'মাগফিরাত'], ['mercy', 'রহমত', 'দয়া'], ['angel', 'angels', 'ফেরেশতা'], ['gabriel', 'jibril', 'জিবরাইল', 'জিবরীল'],
    ['charity', 'sadaqa', 'দান', 'সদকা'], ['orphan', 'এতিম', 'ইয়াতিম'], ['neighbor', 'neighbour', 'প্রতিবেশী'], ['truth', 'truthful', 'সত্য', 'সততা'], ['lie', 'lying', 'মিথ্যা'],
  ].map((g) => ({ id: `w-${g[0]}`, label: g.find((x) => /[\u0980-\u09FF]/.test(x)) || g[0], terms: g, cues: [] })),
  // ---- manners (adab) ----
  { id: 'adab', label: 'আদব / সামাজিক আচরণ', terms: ['আদব', 'আদাব', 'আচরণ', 'শিষ্টাচার', 'মুয়াশারা', 'manners', 'etiquette', 'adab', 'conduct'], cues: ['প্রতিবেশী', 'মেহমান', 'সালাম', 'গিবত', 'ওয়াদা', 'আমানত', 'সম্মান', 'স্নেহ', 'neighbour', 'guest', 'backbiting', 'promise', 'trust'] },
  { id: 'neighbour', label: 'প্রতিবেশীর হক', terms: ['প্রতিবেশী', 'প্রতিবেশীর হক', 'neighbour', 'neighbor', 'jar'], cues: ['পাশের বাড়ি', 'next door'] },
  { id: 'guest', label: 'মেহমানদারি', terms: ['মেহমান', 'মেহমানদারি', 'আতিথেয়তা', 'guest', 'hospitality'], cues: ['আপ্যায়ন', 'খাওয়ানো', 'host'] },
  { id: 'ghibat', label: 'গিবত', terms: ['গিবত', 'গীবত', 'পরনিন্দা', 'backbiting', 'gheebah', 'ghibah'], cues: ['পেছনে কথা', 'নিন্দা', 'gossip'] },
  { id: 'promise', label: 'ওয়াদা রক্ষা', terms: ['ওয়াদা', 'ওয়াদা রক্ষা', 'প্রতিশ্রুতি', 'অঙ্গীকার', 'promise', 'promises', 'keeping promises'], cues: ['কথা রাখা', 'keep word', 'keeping'] },
  { id: 'amanah', label: 'আমানতদারি', terms: ['আমানত', 'আমানতদারি', 'trust', 'trustworthiness', 'amanah'], cues: ['গচ্ছিত', 'বিশ্বস্ত', 'trustworthy'] },
];
