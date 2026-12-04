window.VPP_TPL_CAPACITY = [
  // ===== 子题1 总可调能力研判 =====
  {
    id: "cap-overview-01",
    dom: "capacity",
    topic: "总可调能力研判",
    tags: ["level:high", "status:ok"],
    text: "当前全域可调电力达{cap}万千瓦、可调电量{energy}万千瓦时，涉及去重用户{users}户，整体处于充裕区间。可调资源对最大负荷峰谷差的覆盖较为宽裕，具备在尖峰时段实施跨地市统一调度的物质基础。建议将富余容量纳入备用资源池统筹，避免高价值灵活性资源闲置。"
  },
  {
    id: "cap-overview-02",
    dom: "capacity",
    topic: "总可调能力研判",
    tags: ["level:low", "status:risk"],
    text: "全域可调电力仅{cap}万千瓦、可调电量{energy}万千瓦时，可调资源相对全网峰谷缺口偏紧，处于紧张区间。一旦遭遇极端高温叠加大负荷，现有灵活性储备难以独立平抑尖峰，存在拉限电风险。建议提前激活潜力户、压实需求响应签约容量，并与发电侧调峰、储能协同补位。"
  },
  {
    id: "cap-overview-03",
    dom: "capacity",
    topic: "总可调能力研判",
    tags: ["level:mid", "status:warn"],
    text: "全域可调电力{cap}万千瓦、可调电量{energy}万千瓦时，覆盖{users}户，整体处于中等水平。常态运行下基本可应对一般性负荷波动，但安全裕度有限。建议建立分级触发机制，按峰谷形态动态匹配可调资源，并持续滚动核算缺口，防止裕度被负荷自然增长侵蚀。"
  },
  {
    id: "cap-overview-04",
    dom: "capacity",
    topic: "总可调能力研判",
    tags: ["level:high", "trend:up", "status:ok"],
    text: "可调电力升至{cap}万千瓦并延续上行趋势，反映签约扩容与潜力激活成效显现。资源池扩张为电网迎峰度夏（冬）提供了更厚的灵活性缓冲。建议趁势固化新增可调资源的可用性，开展实测核验，防止“账面容量”与“可调度容量”背离。"
  },
  {
    id: "cap-overview-05",
    dom: "capacity",
    topic: "总可调能力研判",
    tags: ["level:low", "trend:down", "status:risk"],
    text: "可调电力下滑至{cap}万千瓦且趋势向下，灵活性资源持续收缩，叠加负荷刚性增长，安全边际正被双向挤压。这通常源于签约到期未续、用户工况变化或激励不足。建议立即开展资源复核与挽留续签，对流失主力用户逐户回访，遏制可调盘子缩水。"
  },
  {
    id: "cap-overview-06",
    dom: "capacity",
    topic: "总可调能力研判",
    tags: ["level:mid", "trend:flat", "status:warn"],
    text: "可调电力维持在{cap}万千瓦附近、趋势平稳，资源规模阶段性见顶。平稳并不等于安全，若负荷增速高于资源增速，相对裕度仍在下降。建议从存量挖潜与新型主体接入双线发力，避免可调能力建设进入停滞。"
  },
  {
    id: "cap-overview-07",
    dom: "capacity",
    topic: "总可调能力研判",
    tags: ["potential:high", "level:mid"],
    text: "在已激活{cap}万千瓦的基础上，尚有未挖掘潜力{potential}万千瓦、涉及{potentialUsers}户尚未纳入可调度范围。潜力规模可观，意味着当前裕度被低估、提升空间显著。建议把潜力转化为正式签约容量作为下一阶段资源建设重点，优先转化响应速度快、负荷可控性强的用户。"
  },
  {
    id: "cap-overview-08",
    dom: "capacity",
    topic: "总可调能力研判",
    tags: ["level:high", "dim:province", "status:ok"],
    text: "省级口径汇总可调电力{cap}万千瓦、可调电量{energy}万千瓦时，全省资源底盘稳固。需注意省级充裕可能掩盖局部地市紧张，存在“总量够、分布不均、送不到”的结构性问题。建议以省统筹为纲、地市为目，叠加电网潮流约束核算可真正调度到的有效容量。"
  },

  // ===== 子题2 三方案构成 =====
  {
    id: "cap-scheme-01",
    dom: "capacity",
    topic: "三方案构成",
    tags: ["plan:peak", "status:ok"],
    text: "三方案构成中移峰填谷占比{peakShare}%、需求响应{drShare}%、集中检修{maintShare}%，以移峰填谷为主导。说明可调能力主要来自用户负荷的时序腾挪，调节成本低、可重复性强、对生产影响小，宜作为常态化削峰的基础盘优先调用。"
  },
  {
    id: "cap-scheme-02",
    dom: "capacity",
    topic: "三方案构成",
    tags: ["plan:dr", "status:warn"],
    text: "需求响应占比达{drShare}%、显著高于移峰{peakShare}%与检修{maintShare}%，需求响应成为可调主力。该构成下灵活性较多依赖事件型激励，调用伴随补偿成本且受用户意愿波动影响。建议夯实响应基线与履约考核，把“愿意响应”转化为“可靠响应”。"
  },
  {
    id: "cap-scheme-03",
    dom: "capacity",
    topic: "三方案构成",
    tags: ["plan:maint", "status:warn"],
    text: "集中检修占比{maintShare}%居前，移峰{peakShare}%、响应{drShare}%，检修主导特征明显。该口径下可调容量多为计划性停产腾出，时间窗相对固定、临时调度弹性弱。建议将检修计划与电网迎峰时段对齐错峰，把被动停产转化为主动避峰资源。"
  },
  {
    id: "cap-scheme-04",
    dom: "capacity",
    topic: "三方案构成",
    tags: ["plan:peak", "level:high", "status:ok"],
    text: "移峰填谷贡献{peakShare}%且总盘充裕（{cap}万千瓦），低成本灵活性储备厚实。建议优先用移峰资源平抑日内峰谷，把需求响应与检修作为应急梯队保留，形成“先移峰、再响应、后检修”的成本递增式调用次序。"
  },
  {
    id: "cap-scheme-05",
    dom: "capacity",
    topic: "三方案构成",
    tags: ["plan:dr", "trend:up", "status:warn"],
    text: "需求响应占比{drShare}%并持续上升，反映事件型可调资源扩张较快。需警惕过度依赖补偿驱动导致调节成本攀升、用户疲劳。建议同步培育价格型常态化响应，降低对单次邀约的依赖，提升资源的可持续性。"
  },
  {
    id: "cap-scheme-06",
    dom: "capacity",
    topic: "三方案构成",
    tags: ["plan:maint", "trend:flat"],
    text: "检修主导方案占比{maintShare}%、长期平稳，表明本地存在一批工艺性集中检修的高耗能用户。这类资源季节性强、计划性高，宜纳入年度检修-避峰协同排程，在迎峰度夏（冬）前引导其检修窗口前置或后移。"
  },
  {
    id: "cap-scheme-07",
    dom: "capacity",
    topic: "三方案构成",
    tags: ["plan:peak", "dim:industry"],
    text: "从行业看，移峰填谷容量（占比{peakShare}%）主要集中在{topInd}等连续型高耗能行业，其负荷可在班次与工序间腾挪。建议针对该行业制定专属移峰曲线模板，结合分时电价信号引导自发移峰，减少调度干预成本。"
  },
  {
    id: "cap-scheme-08",
    dom: "capacity",
    topic: "三方案构成",
    tags: ["plan:dr", "reliab:low", "status:risk"],
    text: "需求响应占比{drShare}%但履约可靠性偏低，存在“签得多、响应少”的兑现风险。占比高与可靠性低叠加，会放大调度落空概率。建议核减虚高签约容量、建立黑名单与梯度考核，使报量贴近可调度真值。"
  },
  {
    id: "cap-scheme-09",
    dom: "capacity",
    topic: "三方案构成",
    tags: ["plan:peak", "plan:dr", "plan:maint"],
    text: "三方案占比为移峰{peakShare}%、响应{drShare}%、检修{maintShare}%，结构相对均衡。均衡构成有利于按场景灵活组合：日常调峰用移峰、紧急缺口叠加响应、长时段大缺口启用检修腾产，形成多层级、可叠加的调节梯队。"
  },

  // ===== 子题3 去重与三场景重叠 =====
  {
    id: "cap-dedup-01",
    dom: "capacity",
    topic: "去重与场景重叠",
    tags: ["status:warn"],
    text: "三方案理论容量相加存在重复计列，去重后实际涉及用户{users}户、可调电力{cap}万千瓦。同一用户可能同时具备移峰、响应、检修能力，但同一时刻只能执行一种。按口径规则，重叠优先级为检修>响应>移峰，须以去重后的有效容量作为调度依据，严防容量虚增。"
  },
  {
    id: "cap-dedup-02",
    dom: "capacity",
    topic: "去重与场景重叠",
    tags: ["status:risk", "level:low"],
    text: "去重后可调电力降至{cap}万千瓦、覆盖{users}户，与三方案简单加总差距较大，重叠度偏高。这意味着可独立调度的“净灵活性”被高估。在紧张工况下尤须以去重真值排兵布阵，避免按虚高容量下达指令导致实际兑现不足。"
  },
  {
    id: "cap-dedup-03",
    dom: "capacity",
    topic: "去重与场景重叠",
    tags: ["status:ok", "level:high"],
    text: "去重后仍保有可调电力{cap}万千瓦、{users}户，重叠比例较低，资源相对独立。说明三方案覆盖的用户群分化明显、可叠加性好，便于在同一调度窗内组合调用不同方案而互不冲突。"
  },
  {
    id: "cap-dedup-04",
    dom: "capacity",
    topic: "去重与场景重叠",
    tags: ["plan:maint"],
    text: "按“检修>响应>移峰”优先级去重，同时具备检修与其他能力的用户优先归入检修口径。当检修腾产被占用时，其原可承担的移峰/响应容量须从可用池中扣减，调度系统应自动联动剔除，防止一户被重复指派。"
  },
  {
    id: "cap-dedup-05",
    dom: "capacity",
    topic: "去重与场景重叠",
    tags: ["dim:user"],
    text: "去重以户为最小单元，{users}户为剔除跨方案重复后的唯一可调主体。建议为每户建立“能力标签+当前占用状态”画像，实时反映其在某调度时刻属于哪一场景，从源头杜绝多场景对同一负荷的重复计列。"
  },
  {
    id: "cap-dedup-06",
    dom: "capacity",
    topic: "去重与场景重叠",
    tags: ["status:warn", "trend:up"],
    text: "随着潜力激活、多能力用户增多，三场景重叠度上升，去重压力加大。若不及时去重，账面可调（含重复）与净可调的剪刀差会持续扩大。建议把去重核算嵌入日前资源申报环节，逐日刷新有效容量基线。"
  },
  {
    id: "cap-dedup-07",
    dom: "capacity",
    topic: "去重与场景重叠",
    tags: [],
    text: "可调能力的口径核心是“不重复、可兑现”：三方案叠加为理论上限，去重后{cap}万千瓦/{users}户为调度可依赖的下限保障。一切对外发布与缺口测算，均应以去重口径为准，以理论上限作潜力参考而非调度承诺。"
  },

  // ===== 子题4 地市可调分布 =====
  {
    id: "cap-city-01",
    dom: "capacity",
    topic: "地市可调分布",
    tags: ["dim:city", "status:warn"],
    text: "地市分布上，{topCity}以{topCityCap}万千瓦居首，可调资源呈头部集中态势。头部地市既是调节主力也是单点依赖风险源。建议对{topCity}做资源冗余与通道校核，避免可调能力过度押注单一区域而在局部受阻时全局失稳。"
  },
  {
    id: "cap-city-02",
    dom: "capacity",
    topic: "地市可调分布",
    tags: ["dim:city", "status:ok"],
    text: "各地市可调容量分布相对均衡，{topCity}虽以{topCityCap}万千瓦领先但未形成绝对集中。均衡分布有利于属地就近平衡、减少跨区调度的网损与潮流约束，建议维持各地市资源协同建设的节奏。"
  },
  {
    id: "cap-city-03",
    dom: "capacity",
    topic: "地市可调分布",
    tags: ["dim:city", "level:low"],
    text: "{topCity}可调{topCityCap}万千瓦为全省最高，但多数地市可调能力薄弱，区域失衡明显。负荷紧张往往与资源短板地市重叠，形成“缺口在此、资源在彼”的错配。建议对短板地市定向开展用户招募与潜力激活，缩小区域灵活性鸿沟。"
  },
  {
    id: "cap-city-04",
    dom: "capacity",
    topic: "地市可调分布",
    tags: ["dim:city", "trend:up"],
    text: "{topCity}可调能力升至{topCityCap}万千瓦并持续增长，区域龙头地位强化。建议以其为支点构建跨地市互济，把富余灵活性通过省级平台向缺口地市输出，但须先核实跨区输电断面是否留有可调度空间。"
  },
  {
    id: "cap-city-05",
    dom: "capacity",
    topic: "地市可调分布",
    tags: ["dim:city", "plan:peak"],
    text: "从移峰填谷视角，{topCity}贡献了最大的可移峰容量，与其工业负荷密度高度相关。建议在该地市优先部署分时电价与自动移峰策略，把头部地市打造成全省移峰填谷的示范与压舱石。"
  },
  {
    id: "cap-city-06",
    dom: "capacity",
    topic: "地市可调分布",
    tags: ["dim:city", "status:risk", "reliab:low"],
    text: "可调高度集中于{topCity}（{topCityCap}万千瓦）而其响应可靠性不稳，集中度风险与履约风险叠加。一旦头部地市响应打折，全省可调兑现将大幅缩水。建议为其设置备用替代资源，并把可靠性纳入容量有效性折算。"
  },
  {
    id: "cap-city-07",
    dom: "capacity",
    topic: "地市可调分布",
    tags: ["dim:city", "potential:high"],
    text: "{topCity}已激活{topCityCap}万千瓦，仍是潜力释放的重点区域。建议把省级潜力{potential}万千瓦按地市负荷缺口与资源禀赋分解下达，对头部地市设增量目标、对短板地市设覆盖目标，分类施策提升全省可调密度。"
  },

  // ===== 子题5 行业可调 =====
  {
    id: "cap-ind-01",
    dom: "capacity",
    topic: "行业可调",
    tags: ["dim:industry", "status:ok"],
    text: "行业可调以{topInd}为最高，高耗能行业构成可调能力的主体。这类用户单户容量大、负荷集中、可控性强，是调度的优质标的。建议与{topInd}龙头企业建立直连调度通道，把大颗粒度可调资源纳入精细化管理。"
  },
  {
    id: "cap-ind-02",
    dom: "capacity",
    topic: "行业可调",
    tags: ["dim:industry", "plan:maint"],
    text: "{topInd}等行业可调容量多以集中检修方式释放，受工艺连续性约束，临时调用弹性较弱。建议把该行业的年度大修计划纳入电网避峰排程，引导检修窗口与迎峰尖峰对齐，实现以检修代避峰。"
  },
  {
    id: "cap-ind-03",
    dom: "capacity",
    topic: "行业可调",
    tags: ["dim:industry", "plan:peak"],
    text: "有色、钢铁、化工等连续型高耗能行业贡献了主要的移峰填谷容量，其电解、轧制、合成工序可在时段间腾挪。建议针对各行业工艺特性定制移峰曲线，避开关键工序，把可移峰负荷的安全可调比例做实。"
  },
  {
    id: "cap-ind-04",
    dom: "capacity",
    topic: "行业可调",
    tags: ["dim:industry", "level:high"],
    text: "{topInd}单一行业即贡献可观可调容量，行业集中度较高。集中度高便于规模化组织，但也意味着对单一行业景气度的敏感性强。建议拓展第二、第三主力行业，避免行业波动直接传导为可调能力的大幅起落。"
  },
  {
    id: "cap-ind-05",
    dom: "capacity",
    topic: "行业可调",
    tags: ["dim:industry", "reliab:high"],
    text: "{topInd}用户响应可靠性高、负荷可预测性好，是可信赖的基础调节力量。建议将其设为优先调用序列的首位，并通过长协与稳定激励巩固合作，把高可靠行业打造成可调能力的“压舱石”。"
  },
  {
    id: "cap-ind-06",
    dom: "capacity",
    topic: "行业可调",
    tags: ["dim:industry", "potential:high"],
    text: "{topInd}之外，数据中心、充换电、商业楼宇等新型主体可调潜力{potential}万千瓦尚待激活。高耗能存量趋于见顶，新型负荷是增量主战场。建议针对新型主体设计适配的响应产品与计量方式，开辟可调能力第二增长曲线。"
  },
  {
    id: "cap-ind-07",
    dom: "capacity",
    topic: "行业可调",
    tags: ["dim:industry", "status:warn", "trend:down"],
    text: "{topInd}可调容量随行业减产而下行，灵活性盘子受产业景气拖累。可调能力与高耗能生产强绑定，在双碳与产能调整背景下存在结构性收缩压力。建议提前布局非工业灵活性资源，对冲传统行业可调的趋势性下滑。"
  },
  {
    id: "cap-ind-08",
    dom: "capacity",
    topic: "行业可调",
    tags: ["dim:industry"],
    text: "按行业拆分可调能力，有助于把握“谁在贡献灵活性、贡献几何”。{topInd}居首之外，需关注各行业可调电量{energy}万千瓦时的时序分布差异，错峰行业组合调用可平滑整体响应曲线、降低单行业过度动员的影响。"
  },

  // ===== 子题6 潜力挖掘 =====
  {
    id: "cap-pot-01",
    dom: "capacity",
    topic: "潜力挖掘",
    tags: ["potential:high", "status:warn"],
    text: "未挖掘潜力达{potential}万千瓦、涉及{potentialUsers}户尚未纳入可调度，潜力规模显著大于增量需求。这是一座“沉睡的虚拟电厂”。建议按容量大小与响应特性排序，优先转化前列大用户，以最小招募成本撬动最大可调增量。"
  },
  {
    id: "cap-pot-02",
    dom: "capacity",
    topic: "潜力挖掘",
    tags: ["potential:low", "status:ok"],
    text: "未挖掘潜力仅{potential}万千瓦，存量可调资源激活率已较高，挖潜空间趋紧。继续在存量上深挖边际成本上升。建议把工作重心从“激活存量”转向“接入增量”，引导分布式光储、新型负荷等新增主体入池。"
  },
  {
    id: "cap-pot-03",
    dom: "capacity",
    topic: "潜力挖掘",
    tags: ["potential:high", "dim:industry"],
    text: "潜力主要分布在{topInd}及同类高耗能行业，{potentialUsers}户具备条件但尚未签约。这类用户单点容量大、转化效率高。建议对潜力户开展用能诊断与一户一策激励测算，用清晰的收益账推动其从观望转向签约。"
  },
  {
    id: "cap-pot-04",
    dom: "capacity",
    topic: "潜力挖掘",
    tags: ["potential:high", "dim:city"],
    text: "潜力集中在{topCity}等地市，与其工业基础相匹配，可激活容量{potential}万千瓦。建议把潜力激活目标分解至属地，结合本地缺口形势制定激活时间表，让挖潜直接服务于本地保供与削峰。"
  },
  {
    id: "cap-pot-05",
    dom: "capacity",
    topic: "潜力挖掘",
    tags: ["potential:high", "level:low", "status:risk"],
    text: "在可调总量紧张（{cap}万千瓦）的同时尚有{potential}万千瓦潜力未释放，缺口与沉睡资源并存，属典型的“有米不下锅”。建议把潜力激活作为缓解缺口的首要抓手，开辟绿色通道加速签约，将潜力快速转为可调度容量。"
  },
  {
    id: "cap-pot-06",
    dom: "capacity",
    topic: "潜力挖掘",
    tags: ["potential:low", "trend:flat"],
    text: "潜力存量{potential}万千瓦且增长乏力，传统挖潜模式接近天花板。建议创新资源组织方式，通过负荷聚合商整合海量小微与居民可调资源，把分散的“长尾灵活性”聚合成规模化可调能力。"
  },
  {
    id: "cap-pot-07",
    dom: "capacity",
    topic: "潜力挖掘",
    tags: ["potential:high", "reliab:high"],
    text: "待激活潜力中含一批响应可靠性高的优质用户，转化后可直接充实可信赖调节力量。建议设置潜力分级，对高可靠潜力户优先签约并给予更优激励，确保新增容量“招得来、用得上、靠得住”。"
  },
  {
    id: "cap-pot-08",
    dom: "capacity",
    topic: "潜力挖掘",
    tags: ["potential:high"],
    text: "潜力挖掘的本质是把“理论可调”变为“合约可调”。当前{potentialUsers}户、{potential}万千瓦处于未签约状态，建议建立潜力台账与转化漏斗，逐月跟踪线索-接触-测算-签约各环节转化率，让挖潜工作可量化、可考核。"
  },

  // ===== 子题7 历史调节实绩 =====
  {
    id: "cap-hist-01",
    dom: "capacity",
    topic: "历史调节实绩",
    tags: ["status:ok", "reliab:high"],
    text: "历史累计开展调节{histEvents}次、响应电量{histEnergy}万千瓦时，实绩丰富。高频次、大电量的历史业绩印证了资源池的真实可调度性，是优于账面容量的硬证据。建议把历史履约数据反哺到容量有效性评估，对常调常用资源给予信用加权。"
  },
  {
    id: "cap-hist-02",
    dom: "capacity",
    topic: "历史调节实绩",
    tags: ["status:warn", "reliab:low"],
    text: "历史调节仅{histEvents}次、响应电量{histEnergy}万千瓦时，实战检验不足。资源多为“签约即休眠”，真实可调度性缺乏数据支撑。建议组织演练性邀约，通过实测摸清资源真实响应曲线，避免应急时首次调用即出现大面积兑现落空。"
  },
  {
    id: "cap-hist-03",
    dom: "capacity",
    topic: "历史调节实绩",
    tags: ["trend:up"],
    text: "历史调节频次逐年上升、累计响应电量达{histEnergy}万千瓦时，需求侧调节常态化趋势明显。这既反映电网对灵活性依赖加深，也表明用户参与日趋成熟。建议同步完善结算与考核机制，支撑可调能力从“应急动用”走向“市场化常态运营”。"
  },
  {
    id: "cap-hist-04",
    dom: "capacity",
    topic: "历史调节实绩",
    tags: ["status:ok"],
    text: "历史{histEvents}次调节集中在迎峰度夏与度冬时段，季节性特征突出，累计响应{histEnergy}万千瓦时。说明可调能力在年度尖峰窗口发挥了实质性顶峰作用。建议提前按季节负荷形态预排调用计划，把历史规律转化为前瞻性资源预置。"
  },
  {
    id: "cap-hist-05",
    dom: "capacity",
    topic: "历史调节实绩",
    tags: ["dim:city"],
    text: "历史响应电量{histEnergy}万千瓦时中，{topCity}贡献占比领先，是历次调节的主力地市。建议总结其组织经验形成可复制范式，向其他地市推广，把单点的成熟实践沉淀为全省统一的调度组织能力。"
  },
  {
    id: "cap-hist-06",
    dom: "capacity",
    topic: "历史调节实绩",
    tags: ["dim:industry", "reliab:high"],
    text: "从历史看，{topInd}等行业用户多次足额履约，响应电量{histEnergy}万千瓦时中占比突出。可优先把这批“历经实战”的用户列为核心调节队伍，在缺口排序中赋予调用优先级，提升整体兑现确定性。"
  },
  {
    id: "cap-hist-07",
    dom: "capacity",
    topic: "历史调节实绩",
    tags: [],
    text: "历史调节实绩是检验可调能力含金量的最终标尺：{histEvents}次实战、{histEnergy}万千瓦时累计响应，构成评估资源可信度的实证基础。建议把“承诺容量-实际兑现”偏差率纳入用户档案，用历史履约持续校准未来的可调度预期。"
  },

  // ===== 子题8 可调外特性(温度) =====
  {
    id: "cap-temp-01",
    dom: "capacity",
    topic: "温度可调外特性",
    tags: ["status:risk", "level:low"],
    text: "高温工况下可调率降至{hotRate}%，灵活性随气温升高而收紧。极端高温既推高负荷又削弱用户让渡负荷的意愿，形成“越缺越调不动”的负反馈。建议建立温度-可调率修正模型，对高温时段的可用容量做折减预警，防止按常温容量误判裕度。"
  },
  {
    id: "cap-temp-02",
    dom: "capacity",
    topic: "温度可调外特性",
    tags: ["status:ok", "level:high"],
    text: "即便高温情形下可调率仍保持{hotRate}%，资源对温度的鲁棒性较好。说明本地可调结构中工艺型、刚性可让渡负荷占比较高，受空调等舒适性刚需挤占影响小，是迎峰度夏中难得的稳定灵活性来源。"
  },
  {
    id: "cap-temp-03",
    dom: "capacity",
    topic: "温度可调外特性",
    tags: ["status:warn"],
    text: "高温增量负荷的可调覆盖率为{coverage}%，即温升带来的新增负荷仅约{coverage}%可被现有资源平抑。覆盖不足意味着尖峰增量主要靠刚性供应硬扛。建议针对高温敏感型负荷（空调、制冷）定向开发柔性调控产品，提高增量覆盖能力。"
  },
  {
    id: "cap-temp-04",
    dom: "capacity",
    topic: "温度可调外特性",
    tags: ["status:risk", "coverage"],
    text: "高温可调率{hotRate}%且增量覆盖率仅{coverage}%，双指标偏低，高温尖峰平抑能力薄弱。这是迎峰度夏最脆弱的环节。建议把楼宇空调群控、工业冷负荷调节作为攻坚方向，并预留发电与储能应急余量补足覆盖缺口。"
  },
  {
    id: "cap-temp-05",
    dom: "capacity",
    topic: "温度可调外特性",
    tags: ["trend:up"],
    text: "随着柔性资源接入，高温增量覆盖率提升至{coverage}%，可调能力对温度冲击的抵御力增强。建议持续跟踪温度-负荷-可调三者关系，把覆盖率作为迎峰度夏的核心晴雨表，按目标值滚动补强薄弱时段。"
  },
  {
    id: "cap-temp-06",
    dom: "capacity",
    topic: "温度可调外特性",
    tags: ["dim:industry"],
    text: "温度敏感性因行业而异：{topInd}等工艺型负荷可调率受温度影响小，而商业楼宇、居民负荷的可调率随高温明显下滑。建议按温度弹性对资源分层，高温时段优先调用温度不敏感的工艺型资源，把温敏资源留作梯度补充。"
  },
  {
    id: "cap-temp-07",
    dom: "capacity",
    topic: "温度可调外特性",
    tags: ["status:warn", "potential:high"],
    text: "高温时段可调率{hotRate}%偏低，但温敏负荷恰是潜力{potential}万千瓦的富集区。把这部分负荷柔性化，正是提升高温平抑力的关键。建议针对空调、冷链等温敏潜力开展专项激活，将其从尖峰推手转化为可调资源。"
  },
  {
    id: "cap-temp-08",
    dom: "capacity",
    topic: "温度可调外特性",
    tags: [],
    text: "可调能力的“外特性”刻画其在不同气象边界下的真实可用性：当前高温可调率{hotRate}%、增量覆盖率{coverage}%。这提示可调容量并非常数，需结合温度场景动态评估。建议在缺口测算中一律采用对应气象情景下的折减容量，而非常温名义值。"
  },

  // ===== 子题9 响应时间与可靠性 =====
  {
    id: "cap-resp-01",
    dom: "capacity",
    topic: "响应时间与可靠性",
    tags: ["reliab:high", "status:ok"],
    text: "平均响应时间{respTime}分钟、履约可靠性高，资源具备快速可信赖的调节品质。短响应时延使其可承担紧急功率支援，建议将这批快速可靠资源编入分钟级备用序列，作为电网频率与功率扰动的第一道需求侧防线。"
  },
  {
    id: "cap-resp-02",
    dom: "capacity",
    topic: "响应时间与可靠性",
    tags: ["reliab:low", "status:risk"],
    text: "平均响应时间{respTime}分钟偏长且履约可靠性不足，资源更适合可预告的削峰而非应急。响应慢叠加兑现不稳，紧急工况下易“远水难救近火”。建议对慢响应资源仅用于日前计划型调用，应急场景另配快速资源，并强化可靠性考核倒逼改进。"
  },
  {
    id: "cap-resp-03",
    dom: "capacity",
    topic: "响应时间与可靠性",
    tags: ["reliab:high", "plan:dr"],
    text: "需求响应类资源平均响应{respTime}分钟、履约稳定，适合作为事件型削峰主力。建议据响应速度对资源分级：秒级/分钟级用于实时平衡，小时级用于日内削峰，按速度匹配场景，避免快慢资源混用导致调度低效。"
  },
  {
    id: "cap-resp-04",
    dom: "capacity",
    topic: "响应时间与可靠性",
    tags: ["reliab:low", "trend:up"],
    text: "履约可靠性虽偏低但呈上升趋势，平均响应时间收敛至{respTime}分钟，资源成熟度在改善。建议固化考核激励的正向作用，对持续达标用户上调信用等级与激励，对屡次失约者降级出清，以市场机制驱动可靠性爬坡。"
  },
  {
    id: "cap-resp-05",
    dom: "capacity",
    topic: "响应时间与可靠性",
    tags: ["reliab:high", "dim:industry"],
    text: "{topInd}行业用户响应时间短（约{respTime}分钟）、可靠性高，是优质快速资源的集中区。建议与该行业建立自动化需求响应（ADR）直连，由系统直接下达指令，进一步压缩人工环节，把响应时延和不确定性降到最低。"
  },
  {
    id: "cap-resp-06",
    dom: "capacity",
    topic: "响应时间与可靠性",
    tags: ["reliab:high", "level:high"],
    text: "资源池总量{cap}万千瓦、平均响应{respTime}分钟且可靠性高，量足、快、稳兼备。这是高质量灵活性的标志。建议把这类资源作为参与电力辅助服务市场的拳头产品，在保供之外开辟价值变现通道，反哺资源可持续扩张。"
  },
  {
    id: "cap-resp-07",
    dom: "capacity",
    topic: "响应时间与可靠性",
    tags: [],
    text: "响应时间与可靠性共同决定可调容量的“调用品质”：平均{respTime}分钟到位、履约率高低直接影响调度信任度。建议把“容量、速度、可靠性”作为资源画像三维标签，调度按场景需求精准匹配，而非仅看容量大小。"
  },

  // ===== 子题10 用户画像与实名大用户 =====
  {
    id: "cap-user-01",
    dom: "capacity",
    topic: "用户画像与大用户",
    tags: ["dim:user", "level:high"],
    text: "去重可调用户{users}户中，少数实名大用户贡献了大部分可调容量，呈典型“二八”结构。大用户颗粒度大、组织成本低，是调度的核心抓手。建议为头部大用户配置专属客户经理与直连通道，实施一户一档精细化运营。"
  },
  {
    id: "cap-user-02",
    dom: "capacity",
    topic: "用户画像与大用户",
    tags: ["dim:user", "status:risk"],
    text: "可调容量过度依赖少数实名大用户，单户停产或退出即会引发可调能力的明显跳变，集中度风险突出。建议在巩固大用户的同时拓展中小用户与聚合资源，分散单点依赖，把“押注几户”的脆弱结构转向“群体支撑”的韧性结构。"
  },
  {
    id: "cap-user-03",
    dom: "capacity",
    topic: "用户画像与大用户",
    tags: ["dim:user", "dim:industry"],
    text: "实名大用户主要分布于{topInd}行业、集中在{topCity}，画像高度聚焦。建议据此绘制可调能力“资源地图”，把大用户的行业属性、地理分布、能力标签叠加呈现，为分区分行业的差异化调度组织提供底图。"
  },
  {
    id: "cap-user-04",
    dom: "capacity",
    topic: "用户画像与大用户",
    tags: ["dim:user", "reliab:high"],
    text: "核心大用户历史履约稳定、响应可靠，是可信赖的调节基本盘。建议与其签订中长期灵活性合作协议，以稳定激励换取优先调用权与可靠承诺，把松散的逐次邀约升级为绑定的战略合作关系。"
  },
  {
    id: "cap-user-05",
    dom: "capacity",
    topic: "用户画像与大用户",
    tags: ["dim:user", "potential:high"],
    text: "已签约大用户之外，仍有{potentialUsers}户具备大用户特征但未纳入，潜力{potential}万千瓦。建议比对用电容量与负荷曲线筛出“准大用户”，作为下一批重点招募对象，持续壮大头部可调队伍。"
  },
  {
    id: "cap-user-06",
    dom: "capacity",
    topic: "用户画像与大用户",
    tags: ["dim:user"],
    text: "用户画像是把可调能力从“总量数字”还原为“一个个可调度主体”的关键。{users}户去重主体各有容量、速度、可靠性、温度敏感性差异，建议构建多标签用户库，支撑调度按需精准点选，而非笼统平均动员。"
  },

  // ===== 子题11 调度组织建议 =====
  {
    id: "cap-org-01",
    dom: "capacity",
    topic: "调度组织建议",
    tags: ["plan:peak", "plan:dr", "plan:maint"],
    text: "建议按“先移峰、再响应、后检修”的成本-影响递增次序组织调用：日常峰谷用移峰填谷低成本平抑，缺口扩大叠加需求响应，大缺口长时段再启用集中检修腾产。当前移峰{peakShare}%、响应{drShare}%、检修{maintShare}%的构成，正好支撑这一梯级调度设计。"
  },
  {
    id: "cap-org-02",
    dom: "capacity",
    topic: "调度组织建议",
    tags: ["dim:city", "status:warn"],
    text: "建议以省级平台统筹、地市属地执行的两级架构组织调度：缺口地市优先就近调用本地资源，本地不足再经省级平台向{topCity}等富余地市请求互济。跨区调用前须先核校输电断面裕度，避免“调得出、送不到”。"
  },
  {
    id: "cap-org-03",
    dom: "capacity",
    topic: "调度组织建议",
    tags: ["dim:industry", "reliab:high"],
    text: "建议按行业可靠性排定调用优先级：{topInd}等高可靠行业优先、足额调用以确保兑现，可靠性偏低行业作梯度补充并预留冗余。把“按容量排序”升级为“按可信容量排序”，提升整体响应确定性。"
  },
  {
    id: "cap-org-04",
    dom: "capacity",
    topic: "调度组织建议",
    tags: ["level:low", "status:risk"],
    text: "在可调紧张（{cap}万千瓦）情形下，建议启动分级响应预案：先发价格信号引导自主削峰，再分批邀约签约资源，最后启用刚性检修腾产与发储协同。同步加速激活{potential}万千瓦潜力补充资源池，多措并举守住保供底线。"
  },
  {
    id: "cap-org-05",
    dom: "capacity",
    topic: "调度组织建议",
    tags: ["level:high", "status:ok"],
    text: "在资源充裕（{cap}万千瓦）情形下，建议在保供之余推动可调能力市场化运营，组织富余灵活性参与调峰、备用等辅助服务，把“沉淀容量”转化为收益，反哺用户激励与资源扩张，形成正向循环。"
  },
  {
    id: "cap-org-06",
    dom: "capacity",
    topic: "调度组织建议",
    tags: ["reliab:high"],
    text: "建议构建“容量-速度-可靠性”三维调度组织模型：分钟级高可靠资源编入应急备用、可预告资源用于日前削峰、慢响应资源仅作计划型调节。平均响应{respTime}分钟的现状下，按品质分层调用可显著提升组织效率与兑现率。"
  },
  {
    id: "cap-org-07",
    dom: "capacity",
    topic: "调度组织建议",
    tags: [],
    text: "调度组织的总原则是“口径准、分层调、留余量”：以去重后{cap}万千瓦有效容量为调度依据，按方案/地市/行业/品质分层组织，并对温度折减、履约偏差预留安全裕度。建议把上述策略沉淀为标准化调度操作手册，实现可调能力运营的规范化与可复制。"
  }
];
