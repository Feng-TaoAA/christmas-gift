/*
 * 圣诞树页面 · 可修改的配置
 * 改完保存，刷新页面即可生效。
 */
window.CHRISTMAS_CONFIG = {
  // 暗号：我们认识的那一天（滚轮默认停在这里以外的日期）
  unlock: { year: 2024, month: 9, day: 26 },
  wheelStart: { year: 2022, month: 1, day: 1 },
  wheelYears: [2020, 2026],

  // 照片顺序就是这里的顺序。换顺序只需要调整数组。
  // w / h 是原图尺寸（用来保证横竖比例不被拉伸）。
  photos: [
    { src: 'assets/photos/01.jpg', thumb: 'assets/photos/thumbs/01.jpg', w: 1180, h: 1180 },
    { src: 'assets/photos/02.jpg', thumb: 'assets/photos/thumbs/02.jpg', w: 1179, h: 663 },
    { src: 'assets/photos/03.jpg', thumb: 'assets/photos/thumbs/03.jpg', w: 1180, h: 1180 },
    { src: 'assets/photos/04.jpg', thumb: 'assets/photos/thumbs/04.jpg', w: 1179, h: 652 },
    { src: 'assets/photos/05.jpg', thumb: 'assets/photos/thumbs/05.jpg', w: 1200, h: 1600 },
    { src: 'assets/photos/06.jpg', thumb: 'assets/photos/thumbs/06.jpg', w: 1179, h: 710 },
    { src: 'assets/photos/07.jpg', thumb: 'assets/photos/thumbs/07.jpg', w: 1179, h: 652 },
    { src: 'assets/photos/08.jpg', thumb: 'assets/photos/thumbs/08.jpg', w: 1600, h: 1196 },
    { src: 'assets/photos/09.jpg', thumb: 'assets/photos/thumbs/09.jpg', w: 1200, h: 1600 },
    { src: 'assets/photos/10.jpg', thumb: 'assets/photos/thumbs/10.jpg', w: 1600, h: 1067 },
    { src: 'assets/photos/11.jpg', thumb: 'assets/photos/thumbs/11.jpg', w: 1179, h: 773 },
    { src: 'assets/photos/12.jpg', thumb: 'assets/photos/thumbs/12.jpg', w: 1179, h: 793 },
    { src: 'assets/photos/13.jpg', thumb: 'assets/photos/thumbs/13.jpg', w: 1600, h: 1024 },
    { src: 'assets/photos/14.jpg', thumb: 'assets/photos/thumbs/14.jpg', w: 1600, h: 1057 },
    { src: 'assets/photos/15.jpg', thumb: 'assets/photos/thumbs/15.jpg', w: 1179, h: 1124 }
  ],

  // 时间星图：日期、图片、顺序严格按 111.docx；用户指定节点的标题 / 文案逐字照搬，其余节点为简短美化
  timeNodes: [
    {
      date: '2024.9.26',
      title: '故事的开头',
      image: 'assets/time/01.jpg',
      w: 568, h: 427,
      alt: '认识的那天',
      text: '从这一天起，我的世界里多了一个会让我反复想起的人。后来所有的故事，都悄悄从这一天开始。'
    },
    {
      date: '2024.11.9',
      title: '银幕亮起的时候',
      image: 'assets/time/02.jpg',
      w: 533, h: 401,
      alt: '第一次一起看电影',
      text: '这是我们第一次看电影，印象十足的深刻，你因为电影的情节动容落泪，而我在旁边像呆子一样给你递纸。'
    },
    {
      date: '2025.4.12',
      title: '我的生日',
      image: 'assets/time/03.jpg',
      w: 1179, h: 710,
      alt: '第一次一起过生日',
      text: '后来才发现，你的眼神里，居然饱含着这么多爱意。'
    },
    {
      date: '2026.2.11',
      title: '我们走到了一起',
      image: 'assets/time/04.jpg',
      w: 526, h: 702,
      alt: '确定关系',
      position: '50% 85%',
      text: '从这一天起，我们不再只是彼此路过的人。往后的日子，我想把你的名字，写进每一个“以后”里。'
    },
    {
      date: '2026.5.10',
      title: '想好好记住的日子',
      image: 'assets/time/05.jpg',
      w: 382, h: 509,
      alt: '最近一个重要的日子',
      text: '这一天被我悄悄圈了起来，它在我心里留下了许多独特的回忆，我知道，那是幸福的味道。'
    },
    {
      date: '2026.12.15',
      title: '最近一次见面',
      image: 'assets/time/06.jpg',
      w: 580, h: 435,
      alt: '最近一次见面',
      text: '见面的时间总是过得太快，分开的时候，甚至来不及惆怅。一点一滴的甜蜜，一直在滋润着我的心。'
    }
  ],

  // 最后一封信：正文逐字保留原文；breaks 只是按原句停顿分段，不增删改任何字符
  letter: {
    to: '亲爱的菡',
    greeting: '亲爱的菡：',
    body: '宝宝，此时的我们相隔一方，我相信，此时的你，肯定也很想念我吧，可能圣诞节并不是什么重要的节日，但是我也想趁此机会，向你表达我的爱意，因为此时的我，并不能陪伴在你左右，不知道你看到这份小礼物，心里是否会激起一片涟漪呢。不知不觉中，我们已经认识两年多了，在一起也快一年了，时间过得可真快呀。泸州越来越冷了，而我，也在学校每天过着三点一线的日子，教室、食堂、宿舍，很枯燥，很无味，唯有的，是对你的想念。其实学校很多地方我都不想去，我总是会想着，这里我们曾经坐在一起做什么，走到那些地方，只会徒增伤感，但是还有一个地方也很难受，那就是食堂了，每次我路过食堂看到那些沙发的时候就会想，以前我们坐在这里一起吃饭，一起看电视。当然，你走了也有一点时间了，感觉现在的我，变厉害了很多呢，我变坚强了，不会每天都只是伤心难过还有内耗了，但是对你的思念一点都没有少噢，你也一定很想我吧，如果没有的话，那你可得多想我一点。还有就是，要批评你一下，你最近都没咋和我打视频呢，最过分的是，我走的那个室友，和我打视频居然比你还多，目前为止是这样的哈，因为这封信是21号写的，不知道后面四天你会不会给我打视频，宝贝，其实打视频真的只需要几分钟的噢，不用很久，我偶尔看你一眼我就开心了，希望后面你多给我打点视频吧。还有就是，一个人出去上班，很辛苦吧，一个人待在陌生的环境，和陌生的人相处，宝贝你真的很坚强。离我放假的时间越来越近啦，但是春节我不能陪你，有点烦，不过除了春节那几天，其他时间我都会尽力去陪你的，我会提前给我哥他们说，我想待那边，不管是做什么，我都会努力地陪伴你的，好啦，就说这么多吧，其实还有很多话呢，最后想叮嘱你几句话，自己一个人在外面，一定要照顾好自己噢，每天都要吃饱饭，吃的饱饱的才有精力去应付别人，还有就是生病了不能硬扛噢，不要侥幸心理，要乖乖地吃药，一定要照顾好自己，答应我好吗宝贝，爱你，期待下次见面。',
    breaks: [
      '心里是否会激起一片涟漪呢。',
      '时间过得可真快呀。',
      '是对你的想念。',
      '一起看电视。',
      '那你可得多想我一点。',
      '希望后面你多给我打点视频吧。',
      '宝贝你真的很坚强。',
      '我都会努力地陪伴你的，',
      '才有精力去应付别人，'
    ],
    signature: '爱你的我',
    date: '2026年12月25日'
  }
};
