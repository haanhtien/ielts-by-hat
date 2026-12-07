import fs from 'fs';
import path from 'path';

function createSampleWav(filePath) {
  if (fs.existsSync(filePath)) return;
  const sampleRate = 22050;
  const durationSec = 45;
  const numSamples = sampleRate * durationSec;
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = numSamples * blockAlign;

  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  // Pleasant IELTS-style section intro chimes at 0s, 15s, 30s
  const cues = [
    { start: 0.5, freq: 523.25, len: 0.4 },
    { start: 0.95, freq: 659.25, len: 0.45 },
    { start: 1.45, freq: 783.99, len: 0.7 },
    { start: 15.0, freq: 587.33, len: 0.4 },
    { start: 15.45, freq: 783.99, len: 0.6 },
    { start: 30.0, freq: 659.25, len: 0.4 },
    { start: 30.45, freq: 880.0, len: 0.7 }
  ];

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    let val = 0;
    for (const c of cues) {
      if (t >= c.start && t < c.start + c.len) {
        const localT = t - c.start;
        const env = Math.sin((Math.PI * localT) / c.len);
        val += Math.sin(2 * Math.PI * c.freq * localT) * env * 0.25;
      }
    }
    const clamped = Math.max(-1, Math.min(1, val));
    buffer.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }

  fs.writeFileSync(filePath, buffer);
}

function createSampleChartSvg(filePath) {
  if (fs.existsSync(filePath)) return;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 760 440" width="760" height="440" font-family="Inter, Arial, sans-serif">
  <rect width="760" height="440" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.5" rx="6"/>
  <text x="380" y="34" text-anchor="middle" font-size="16" font-weight="700" fill="#0f172a">Daily Time Spent on Digital Media by Age Group (Hours/Day)</text>
  <text x="380" y="54" text-anchor="middle" font-size="12" fill="#475569">Survey of 5,000 Urban Residents — 2015, 2020 and 2025</text>

  <!-- Legend -->
  <rect x="240" y="70" width="14" height="14" fill="#1e3a8a" rx="2"/>
  <text x="260" y="81" font-size="12" fill="#334155">2015</text>
  <rect x="340" y="70" width="14" height="14" fill="#0284c7" rx="2"/>
  <text x="360" y="81" font-size="12" fill="#334155">2020</text>
  <rect x="440" y="70" width="14" height="14" fill="#0d9488" rx="2"/>
  <text x="460" y="81" font-size="12" fill="#334155">2025</text>

  <!-- Gridlines & Y-axis -->
  <g stroke="#e2e8f0" stroke-width="1">
    <line x1="80" y1="360" x2="710" y2="360"/>
    <line x1="80" y1="305" x2="710" y2="305"/>
    <line x1="80" y1="250" x2="710" y2="250"/>
    <line x1="80" y1="195" x2="710" y2="195"/>
    <line x1="80" y1="140" x2="710" y2="140"/>
  </g>
  <line x1="80" y1="115" x2="80" y2="360" stroke="#334155" stroke-width="1.5"/>
  <line x1="80" y1="360" x2="710" y2="360" stroke="#334155" stroke-width="1.5"/>

  <!-- Y-axis labels (0 to 8 hours, 27.5px per hour) -->
  <g font-size="11" fill="#475569" text-anchor="end">
    <text x="70" y="364">0</text>
    <text x="70" y="309">2</text>
    <text x="70" y="254">4</text>
    <text x="70" y="199">6</text>
    <text x="70" y="144">8</text>
  </g>
  <text x="26" y="240" transform="rotate(-90 26 240)" text-anchor="middle" font-size="12" font-weight="600" fill="#334155">Hours per day</text>

  <!-- Group 1: 18-24 (4.2, 5.8, 7.1) -->
  <rect x="115" y="244.5" width="32" height="115.5" fill="#1e3a8a"/>
  <text x="131" y="239" text-anchor="middle" font-size="10" fill="#1e293b">4.2</text>
  <rect x="151" y="200.5" width="32" height="159.5" fill="#0284c7"/>
  <text x="167" y="195" text-anchor="middle" font-size="10" fill="#1e293b">5.8</text>
  <rect x="187" y="164.75" width="32" height="195.25" fill="#0d9488"/>
  <text x="203" y="159" text-anchor="middle" font-size="10" fill="#1e293b">7.1</text>
  <text x="167" y="382" text-anchor="middle" font-size="12" font-weight="600" fill="#1e293b">18–24</text>

  <!-- Group 2: 25-44 (3.5, 4.9, 6.2) -->
  <rect x="265" y="263.75" width="32" height="96.25" fill="#1e3a8a"/>
  <text x="281" y="258" text-anchor="middle" font-size="10" fill="#1e293b">3.5</text>
  <rect x="301" y="225.25" width="32" height="134.75" fill="#0284c7"/>
  <text x="317" y="220" text-anchor="middle" font-size="10" fill="#1e293b">4.9</text>
  <rect x="337" y="189.5" width="32" height="170.5" fill="#0d9488"/>
  <text x="353" y="184" text-anchor="middle" font-size="10" fill="#1e293b">6.2</text>
  <text x="317" y="382" text-anchor="middle" font-size="12" font-weight="600" fill="#1e293b">25–44</text>

  <!-- Group 3: 45-64 (2.1, 3.4, 4.6) -->
  <rect x="415" y="302.25" width="32" height="57.75" fill="#1e3a8a"/>
  <text x="431" y="297" text-anchor="middle" font-size="10" fill="#1e293b">2.1</text>
  <rect x="451" y="266.5" width="32" height="93.5" fill="#0284c7"/>
  <text x="467" y="261" text-anchor="middle" font-size="10" fill="#1e293b">3.4</text>
  <rect x="487" y="233.5" width="32" height="126.5" fill="#0d9488"/>
  <text x="503" y="228" text-anchor="middle" font-size="10" fill="#1e293b">4.6</text>
  <text x="467" y="382" text-anchor="middle" font-size="12" font-weight="600" fill="#1e293b">45–64</text>

  <!-- Group 4: 65+ (1.0, 2.0, 3.2) -->
  <rect x="565" y="332.5" width="32" height="27.5" fill="#1e3a8a"/>
  <text x="581" y="327" text-anchor="middle" font-size="10" fill="#1e293b">1.0</text>
  <rect x="601" y="305" width="32" height="55" fill="#0284c7"/>
  <text x="617" y="300" text-anchor="middle" font-size="10" fill="#1e293b">2.0</text>
  <rect x="637" y="272" width="32" height="88" fill="#0d9488"/>
  <text x="653" y="267" text-anchor="middle" font-size="10" fill="#1e293b">3.2</text>
  <text x="617" y="382" text-anchor="middle" font-size="12" font-weight="600" fill="#1e293b">65+</text>

  <text x="380" y="416" text-anchor="middle" font-size="11" fill="#64748b">Age Group (Years) — Source: National Digital Media Institute</text>
</svg>`;
  fs.writeFileSync(filePath, svg, 'utf8');
}

export function getInitialData(uploadsDir) {
  if (uploadsDir) {
    try {
      createSampleWav(path.join(uploadsDir, 'sample-listening-01.wav'));
      createSampleChartSvg(path.join(uploadsDir, 'sample-writing-chart-01.svg'));
    } catch {
      // Serverless read-only filesystem: sample assets are served from /samples/ CDN
    }
  }

  const now = new Date().toISOString();

  return {
    teacherPasscode: 'teacher123',
    testGroups: [
      { id: 'grp-foundation', name: 'Band 4.0 – 5.0 (Foundation)', description: 'Core IELTS skills and foundational question types', color: '#0f766e', order: 1 },
      { id: 'grp-intermediate', name: 'Band 5.5 – 6.5 (Intermediate)', description: 'Standard exam difficulty targeting Band 6.0–6.5', color: '#1d4ed8', order: 2 },
      { id: 'grp-advanced', name: 'Band 7.0 – 8.0+ (Advanced)', description: 'Challenging academic passages and high-band tasks', color: '#c8102e', order: 3 },
      { id: 'grp-mock', name: 'Full Mock Exams', description: 'Authentic full-length test simulations', color: '#0f2942', order: 4 }
    ],
    tests: [
      {
        id: 'test-listening-01',
        title: 'Cambridge IELTS 19 — Listening Test 1 (Sample)',
        skill: 'listening',
        category: 'both',
        durationMinutes: 32,
        description: 'Sample 2-part CD-IELTS Listening test (Form Completion & Multiple Choice). Upload your own MP3 audio in the Teacher Portal to replace the sample track.',
        audioUrl: '/samples/sample-listening-01.wav',
        transcript: 'Part 1: Receptionist: Good morning, Riverdale Sports Centre. Applicant: Hi, my name is Sarah Thornton, T-H-O-R-N-T-O-N. I live at 24 Oakwood Avenue. I would like the Silver membership which costs 48 pounds per month, starting on Tuesday. I prefer swimming in the evening.\n\nPart 2: Guide: Welcome to the Botanical Conservatory. The glasshouse was originally built in 1892. Our newest exhibition focuses on medicinal plants from tropical rainforests. Visitors should note that the cafe closes at 4:30 pm.',
        createdAt: now,
        parts: [
          {
            id: 'l-p1',
            title: 'Part 1',
            subtitle: 'Questions 1–5',
            instructions: 'Complete the form below. Write ONE WORD AND/OR A NUMBER for each answer.',
            contextText: 'RIVERDALE SPORTS CENTRE — NEW MEMBER APPLICATION\nApplicant Name: Sarah [1]\nAddress: [2] Oakwood Avenue\nSelected Plan: Silver Membership (£[3] / month)\nPreferred Start Day: [4]\nMain Activity: [5]',
            questions: [
              {
                id: 'lq1',
                number: 1,
                type: 'fill_blank',
                prompt: 'Applicant surname: Sarah ______',
                options: [],
                answer: 'Thornton',
                explanation: 'Người nói đánh vần họ là T-H-O-R-N-T-O-N.'
              },
              {
                id: 'lq2',
                number: 2,
                type: 'fill_blank',
                prompt: 'House number on Oakwood Avenue: ______',
                options: [],
                answer: '24|twenty-four|twenty four',
                explanation: 'Địa chỉ được nhắc đến là 24 Oakwood Avenue.'
              },
              {
                id: 'lq3',
                number: 3,
                type: 'fill_blank',
                prompt: 'Monthly cost of Silver Membership: £______',
                options: [],
                answer: '48|forty-eight',
                explanation: 'Gói Silver có giá 48 bảng mỗi tháng.'
              },
              {
                id: 'lq4',
                number: 4,
                type: 'fill_blank',
                prompt: 'Preferred start day: ______',
                options: [],
                answer: 'Tuesday',
                explanation: 'Học viên chọn bắt đầu vào thứ Ba (Tuesday).'
              },
              {
                id: 'lq5',
                number: 5,
                type: 'fill_blank',
                prompt: 'Main activity in the evening: ______',
                options: [],
                answer: 'swimming',
                explanation: 'Cô ấy thích đi bơi (swimming) vào buổi tối.'
              }
            ]
          },
          {
            id: 'l-p2',
            title: 'Part 2',
            subtitle: 'Questions 6–8',
            instructions: 'Choose the correct letter, A, B or C.',
            contextText: 'BOTANICAL CONSERVATORY — AUDIO TOUR',
            questions: [
              {
                id: 'lq6',
                number: 6,
                type: 'mcq',
                prompt: 'When was the main glasshouse originally constructed?',
                options: ['A. 1872', 'B. 1892', 'C. 1912'],
                answer: 'B',
                explanation: 'Hướng dẫn viên cho biết nhà kính được xây dựng vào năm 1892.'
              },
              {
                id: 'lq7',
                number: 7,
                type: 'mcq',
                prompt: 'What is the theme of the newest exhibition?',
                options: [
                  'A. Desert cacti and succulents',
                  'B. Rare alpine orchids',
                  'C. Medicinal plants from tropical rainforests'
                ],
                answer: 'C',
                explanation: 'Triển lãm mới nhất tập trung vào thực vật dược liệu rừng nhiệt đới.'
              },
              {
                id: 'lq8',
                number: 8,
                type: 'mcq',
                prompt: 'What time does the conservatory cafe close?',
                options: ['A. 4:00 pm', 'B. 4:30 pm', 'C. 5:15 pm'],
                answer: 'B',
                explanation: 'Quán cà phê đóng cửa lúc 4:30 chiều.'
              }
            ]
          }
        ]
      },
      {
        id: 'test-reading-01',
        title: 'IELTS Academic Reading — Urban Microclimates & Vertical Forests',
        skill: 'reading',
        category: 'both',
        durationMinutes: 60,
        description: 'Academic Reading test with 2 passages featuring True/False/Not Given, Fill-in-the-blank, and Multiple Choice with live text highlighting.',
        createdAt: now,
        parts: [
          {
            id: 'r-p1',
            title: 'Passage 1',
            subtitle: 'Questions 1–6',
            instructions: 'You should spend about 20 minutes on Questions 1–6, which are based on Reading Passage 1 below.',
            passageTitle: 'The Rise of Vertical Forests in Modern Cities',
            passageSubtitle: 'How high-rise architecture is incorporating living ecosystems to combat urban heat.',
            passageContent: [
              'A. Over the past two decades, rapidly expanding metropolitan centres have struggled with the urban heat island effect, a phenomenon in which concrete, asphalt and glass absorb solar radiation and raise city temperatures significantly above those of surrounding rural areas. Traditional parks remain effective, yet soaring land prices in dense financial districts rarely allow municipalities to reserve vast horizontal tracts for greenery.',
              'B. In response, Italian architect Stefano Boeri pioneered the Bosco Verticale—or "Vertical Forest"—in Milan, completed in 2014. Rather than surrounding residential towers with lawns at street level, the design cantilevers deep reinforced-concrete balconies capable of supporting over 800 full-sized trees, 4,500 shrubs and 15,000 perennial plants across two towers. Each plant species was wind-tunnel tested to ensure survival at altitudes exceeding 100 metres.',
              'C. Thermal imaging studies conducted during peak summer months reveal that shaded facades on Bosco Verticale register surface temperatures up to 30 degrees Celsius cooler than adjacent glass curtain-wall buildings. This biological insulation reduces residents’ reliance on mechanical air conditioning by nearly 30 percent, while the foliage simultaneously filters airborne particulate matter and dampens traffic noise.',
              'D. Critics, however, caution that vertical forests are neither cheap nor universally practical. Structural reinforcement required to hold saturated soil and mature trees increases initial construction costs by an estimated 5 to 8 percent. Furthermore, specialised arborists—often dubbed "flying gardeners"—must abseil down the towers twice a year to prune branches and inspect irrigation lines, driving up annual maintenance fees.'
            ],
            questions: [
              {
                id: 'rq1',
                number: 1,
                type: 'tfng',
                prompt: 'High land costs in crowded city centres often prevent governments from building large ground-level parks.',
                options: ['TRUE', 'FALSE', 'NOT GIVEN'],
                answer: 'TRUE',
                explanation: 'Đoạn A: "soaring land prices in dense financial districts rarely allow municipalities to reserve vast horizontal tracts for greenery."'
              },
              {
                id: 'rq2',
                number: 2,
                type: 'tfng',
                prompt: 'Bosco Verticale was originally designed as an office complex rather than residential towers.',
                options: ['TRUE', 'FALSE', 'NOT GIVEN'],
                answer: 'FALSE',
                explanation: 'Đoạn B ghi rõ đây là "residential towers" (tòa tháp dân cư).'
              },
              {
                id: 'rq3',
                number: 3,
                type: 'tfng',
                prompt: 'All residents of Bosco Verticale are required to attend gardening workshops.',
                options: ['TRUE', 'FALSE', 'NOT GIVEN'],
                answer: 'NOT GIVEN',
                explanation: 'Bài đọc không đề cập đến việc cư dân phải tham gia lớp học làm vườn.'
              },
              {
                id: 'rq4',
                number: 4,
                type: 'fill_blank',
                prompt: 'Before installation, plant species were tested in a ______ to make sure they could withstand high-altitude conditions. (TWO WORDS)',
                options: [],
                answer: 'wind tunnel|wind-tunnel',
                explanation: 'Đoạn B: "Each plant species was wind-tunnel tested..."'
              },
              {
                id: 'rq5',
                number: 5,
                type: 'fill_blank',
                prompt: 'Cooling from the plants lowers air-conditioning usage by almost ______ percent. (ONE NUMBER)',
                options: [],
                answer: '30|thirty',
                explanation: 'Đoạn C: "reduces residents’ reliance on mechanical air conditioning by nearly 30 percent."'
              },
              {
                id: 'rq6',
                number: 6,
                type: 'mcq',
                prompt: 'Why are maintenance fees higher in vertical forests according to Paragraph D?',
                options: [
                  'A. Trees must be replaced every two years due to wind damage',
                  'B. Trained specialists must climb down the exterior to care for the plants',
                  'C. Residents have to pay an environmental tax to the city',
                  'D. Soil needs to be imported from rural forests'
                ],
                answer: 'B',
                explanation: 'Đoạn D: "specialised arborists... must abseil down the towers twice a year to prune branches and inspect irrigation lines."'
              }
            ]
          },
          {
            id: 'r-p2',
            title: 'Passage 2',
            subtitle: 'Questions 7–10',
            instructions: 'Read Passage 2 and answer Questions 7–10.',
            passageTitle: 'Sleep, Memory Consolidation and Deep Learning',
            passageSubtitle: 'Neuroscientists uncover how quiet hours reorganise human knowledge.',
            passageContent: [
              'A. For centuries, sleep was viewed as a passive shutdown of the mind—a biological pause button required merely to conserve energy. Modern neuroimaging has overturned that assumption. Far from being idle, the sleeping brain cycles through distinct electrical stages that actively sort, stabilise and integrate memories formed during waking hours.',
              'B. During slow-wave sleep, neurons in the hippocampus replay compressed sequences of the day’s experiences, transferring fragile short-term traces into the neocortex for long-term storage. Later in the night, rapid eye movement (REM) sleep strengthens creative associations, allowing seemingly unrelated concepts to connect in novel ways.',
              'C. Controlled experiments with university students demonstrate that participants who sleep for eight hours after studying complex vocabulary recall significantly more items 24 hours later than peers who stay awake for the same period. Even brief daytime naps lasting 20 to 30 minutes can restore alertness, though deep declarative memory consolidation relies heavily on uninterrupted nocturnal cycles.'
            ],
            questions: [
              {
                id: 'rq7',
                number: 7,
                type: 'tfng',
                prompt: 'Historically, people believed the brain remained largely inactive during sleep.',
                options: ['TRUE', 'FALSE', 'NOT GIVEN'],
                answer: 'TRUE',
                explanation: 'Đoạn A: "For centuries, sleep was viewed as a passive shutdown of the mind."'
              },
              {
                id: 'rq8',
                number: 8,
                type: 'fill_blank',
                prompt: 'During slow-wave sleep, memories are transferred from the hippocampus to the ______ for long-term storage. (ONE WORD)',
                options: [],
                answer: 'neocortex',
                explanation: 'Đoạn B: "transferring fragile short-term traces into the neocortex for long-term storage."'
              },
              {
                id: 'rq9',
                number: 9,
                type: 'mcq',
                prompt: 'Which sleep stage is particularly associated with forming creative connections?',
                options: [
                  'A. Slow-wave sleep',
                  'B. Rapid eye movement (REM) sleep',
                  'C. Daytime micro-naps',
                  'D. Light drowsiness'
                ],
                answer: 'B',
                explanation: 'Đoạn B: "rapid eye movement (REM) sleep strengthens creative associations."'
              },
              {
                id: 'rq10',
                number: 10,
                type: 'tfng',
                prompt: 'A 20-minute nap provides the exact same deep memory consolidation as a full night of sleep.',
                options: ['TRUE', 'FALSE', 'NOT GIVEN'],
                answer: 'FALSE',
                explanation: 'Đoạn C cho biết giấc ngủ ngắn phục hồi sự tỉnh táo, nhưng củng cố trí nhớ sâu phụ thuộc nhiều vào chu kỳ ngủ đêm không gián đoạn.'
              }
            ]
          }
        ]
      },
      {
        id: 'test-writing-01',
        title: 'IELTS Academic Writing — Full Test 01 (Bar Chart & Education Essay)',
        skill: 'writing',
        category: 'both',
        durationMinutes: 60,
        description: 'Includes Task 1 (Digital Media Bar Chart) and Task 2 (AI & Education Essay) with split-screen layout, live word count, and exam spellcheck lockdown.',
        createdAt: now,
        tasks: [
          {
            id: 'wt1',
            taskNumber: 1,
            title: 'Writing Task 1',
            suggestedMinutes: 20,
            minWords: 150,
            prompt: 'The bar chart below shows the average number of hours spent daily on digital media by four different age groups in 2015, 2020, and 2025.\n\nSummarise the information by selecting and reporting the main features, and make comparisons where relevant.\n\nWrite at least 150 words.',
            imageUrl: '/samples/sample-writing-chart-01.svg',
            sampleAnswer: 'The bar chart compares the daily duration of digital media consumption across four age brackets in 2015, 2020, and 2025.\n\nOverall, daily usage rose steadily across every demographic over the decade, with younger cohorts consistently spending substantially more time online than older residents.\n\nIn 2015, the 18–24 group led at 4.2 hours per day, climbing to 5.8 hours in 2020 and reaching a peak of 7.1 hours by 2025. A parallel trajectory appeared among adults aged 25–44, whose average rose from 3.5 to 6.2 hours over the ten-year period.\n\nAlthough older groups logged fewer hours, their relative growth was striking. Those aged 45–64 more than doubled their usage from 2.1 to 4.6 hours, while seniors aged 65 and over tripled their daily screen time from 1.0 hour in 2015 to 3.2 hours in 2025.'
          },
          {
            id: 'wt2',
            taskNumber: 2,
            title: 'Writing Task 2',
            suggestedMinutes: 40,
            minWords: 250,
            prompt: 'Some people believe that artificial intelligence tools will eventually replace human teachers in classrooms, while others argue that human educators remain irreplaceable.\n\nDiscuss both views and give your own opinion.\n\nGive reasons for your answer and include any relevant examples from your own knowledge or experience.\n\nWrite at least 250 words.',
            imageUrl: '',
            sampleAnswer: 'Advances in artificial intelligence have sparked intense debate over the future role of educators. While some contend that adaptive software could eventually take over classroom instruction, I firmly believe that AI should serve as a supportive assistant rather than a replacement for human teachers.\n\nProponents of AI-led education point to personalisation and efficiency. Intelligent tutoring systems can analyse a student’s mistakes instantaneously, tailor practice exercises to individual weaknesses, and provide 24-hour feedback without fatigue. For overcrowded schools lacking specialist instructors, such tools can narrow educational gaps at relatively low cost.\n\nNevertheless, education extends far beyond transmitting factual knowledge. Human teachers cultivate emotional intelligence, moral judgement, and social collaboration—qualities shaped through empathy, mentorship, and spontaneous classroom dialogue. A skilled teacher notices when a quiet student is anxious or unmotivated and adapts their encouragement accordingly, a nuanced human connection that algorithms cannot genuinely replicate.\n\nIn conclusion, although AI excels at delivering personalised drills and automating grading, human educators remain indispensable for inspiring curiosity and guiding holistic personal development. The most effective classrooms of the future will pair intelligent technology with dedicated human teachers.'
          }
        ]
      },
      {
        id: 'test-speaking-01',
        title: 'IELTS Speaking — Full Mock Interview (Hometown, Memorable Journey & Travel)',
        skill: 'speaking',
        category: 'both',
        durationMinutes: 14,
        description: 'Full 3-part Speaking test (Part 1 Interview, Part 2 Cue Card with 1-min prep + 2-min speak, Part 3 Discussion) with untimed Take Note and audio submission.',
        createdAt: now,
        speakingParts: [
          {
            id: 'sp1',
            partNumber: 1,
            title: 'Part 1: Introduction & Interview',
            prepSeconds: 0,
            speakSeconds: 240,
            instructions: 'Trả lời tự nhiên các câu hỏi ngắn bên dưới (khoảng 2–3 câu cho mỗi câu hỏi). Bấm nút Thu âm để bắt đầu.',
            questions: [
              'Can you tell me a little bit about your hometown?',
              'What do you like most about living there?',
              'Has your hometown changed much over the last few years?',
              'Would you like to live there in the future? Why or why not?'
            ],
            sampleNotes: 'Band 7.5+ tip: Mở rộng câu trả lời bằng lý do cụ thể và ví dụ, sử dụng thì hiện tại hoàn thành khi nói về sự thay đổi (e.g., "has undergone rapid urbanisation").'
          },
          {
            id: 'sp2',
            partNumber: 2,
            title: 'Part 2: Individual Long Turn (Cue Card)',
            prepSeconds: 60,
            speakSeconds: 120,
            instructions: 'Bạn có 1 phút để chuẩn bị ghi chú và tối đa 2 phút để nói liên tục về chủ đề dưới đây.',
            cueCardTopic: 'Describe a memorable journey you took that took longer than you expected.',
            cueCardBullets: [
              'Where you were going',
              'Who you travelled with',
              'Why it took longer than expected',
              'And explain how you felt about the experience'
            ],
            questions: [],
            sampleNotes: 'Band 7.5+ tip: Kể theo trình tự thời gian (Past Simple + Past Continuous + Past Perfect), nhấn mạnh cảm xúc ban đầu vs cảm xúc sau khi kết thúc chuyến đi.'
          },
          {
            id: 'sp3',
            partNumber: 3,
            title: 'Part 3: Two-way Discussion',
            prepSeconds: 0,
            speakSeconds: 240,
            instructions: 'Thảo luận chuyên sâu hơn các câu hỏi mang tính xã hội liên quan đến chủ đề du lịch và giao thông.',
            questions: [
              'Why do some people prefer travelling by train rather than flying?',
              'How has modern technology changed the way people plan their holidays?',
              'Do you think international tourism brings more benefits or drawbacks to local communities?'
            ],
            sampleNotes: 'Band 7.5+ tip: Đưa ra góc nhìn đa chiều (On the one hand... However...), tránh chỉ kể chuyện cá nhân mà hãy khái quát hóa.'
          }
        ]
      }
    ],
    submissions: []
  };
}
