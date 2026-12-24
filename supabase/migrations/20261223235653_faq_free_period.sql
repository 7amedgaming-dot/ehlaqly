-- L05-14: the help answer still promised «the first month free». The free period follows the launch offer until 30 Dec 2026
-- and is 7 days from 31 Dec (R19.8), so the answer names no length: the plan screen shows the current one.
-- Only the original text is replaced; an answer the team already rewrote stays.
update faq set updated_at = now(),
  q_ar = 'فيه فترة مجانية؟',
  a_ar = 'أيوه، المحل الجديد ليه فترة مجانية بتبدأ من يوم ما الإدارة تفعّله. وبعدها أول شهر مدفوع عليه خصم، ما عدا باقة System Only. الفترة المجانية والخصم مرة واحدة لصاحب المحل. المدة والأسعار الحالية ظاهرة في شاشة الاشتراك.',
  q_en = 'Is there a free period?',
  a_en = 'Yes, a new shop gets a free period from the day the admin activates it. After it, the first paid month is discounted, except on System Only. The free period and the discount are once per shop owner. The current length and prices are on the plan screen.'
where q_ar = 'فيه شهر مجاني؟' and a_ar like 'أيوه، أول شهر مجاني من يوم%';
