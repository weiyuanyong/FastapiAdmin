// 极端场景域(scenario)规则解读模板
// 8 类场景:summer 迎峰度夏 / winter 迎峰度冬 / heat 高温 / cold 低温寒潮
//           storm 暴雨内涝 / freeze 冰冻雨雪 / gale 强对流大风 / holiday 节假日
// 占位符:{scene}场景名 {covUsers}覆盖户数 {hitDays}天气命中天数
//        {cap}可调能力(万千瓦) {topCity}重点地市 {missCity}缺数据地市(如丽水)
// 标签轴:scene:* / coverage:high|low / hit:real|fallback / status:ok|warn|risk
window.VPP_TPL_SCENARIO = [

  /* ============ summer 迎峰度夏(保供重点) ============ */
  {
    id: "scn-summer-cov-01",
    dom: "scenario",
    topic: "覆盖态势",
    tags: ["scene:summer", "coverage:high", "status:ok"],
    text: "{scene}研判范围内,虚拟电厂可观测可调资源已覆盖 {covUsers} 户,以 {topCity} 为负荷高地形成主力聚合区。在全省空调降温负荷集中拉升的背景下,该覆盖规模具备参与晚高峰削峰的基本盘,建议将其纳入度夏保供资源台账的优先核验对象。"
  },
  {
    id: "scn-summer-cov-02",
    dom: "scenario",
    topic: "覆盖态势",
    tags: ["scene:summer", "coverage:low", "status:warn"],
    text: "当前{scene}覆盖户数仅 {covUsers} 户,聚合规模偏薄,难以独立支撑全省尖峰时段的刚性缺口。迎峰度夏是全年保供压力最重的窗口,建议在 {topCity} 等负荷重心加快资源扩面,并对覆盖空白区做兜底电源预案,不可将现有覆盖等同于全域可调能力。"
  },
  {
    id: "scn-summer-cap-03",
    dom: "scenario",
    topic: "可调能力适配",
    tags: ["scene:summer", "coverage:high", "status:ok"],
    text: "结合空调负荷占比与用户响应弹性测算,{scene}场景下聚合可调能力约 {cap} 万千瓦,与午后至晚间双高峰的降温负荷曲线方向一致。该能力可作为度夏需求响应的可调度增量,建议按尖峰电价时段提前下发预备调用指令,锁定响应资源。"
  },
  {
    id: "scn-summer-cap-04",
    dom: "scenario",
    topic: "可调能力适配",
    tags: ["scene:summer", "coverage:low", "status:warn"],
    text: "{scene}测算可调能力 {cap} 万千瓦,但其中工商业柔性负荷与居民空调的可中断深度受连续高温影响存在衰减:连日酷热下用户降温刚需上升、自愿压减意愿下降,实际可兑现能力可能低于标称值,研判时应对该能力打折并保留备用容量。"
  },
  {
    id: "scn-summer-hit-05",
    dom: "scenario",
    topic: "天气命中",
    tags: ["scene:summer", "hit:real", "status:ok"],
    text: "{scene}研判已匹配到 {hitDays} 天真实高温实绩日,以历史同等气温下的实际响应表现回算可调潜力,样本贴合度较高。此类基于真实负荷实绩的能力估计可信度优于经验回退值,建议优先采信并据此校准本轮度夏的响应基线。"
  },
  {
    id: "scn-summer-hit-06",
    dom: "scenario",
    topic: "天气命中",
    tags: ["scene:summer", "hit:fallback", "status:warn"],
    text: "本次{scene}未命中足量高温实绩日(命中 {hitDays} 天),可调能力 {cap} 万千瓦系由回退固定值估算得出,而非真实历史实绩。须诚实标注其为经验兜底值:它代表典型工况下的预期量级,不能等同于实测响应,迎峰度夏调度决策应辅以实时滚动校核。"
  },
  {
    id: "scn-summer-risk-07",
    dom: "scenario",
    topic: "风险研判",
    tags: ["scene:summer", "coverage:high", "status:risk"],
    text: "若{scene}遭遇大范围持续晴热叠加来水偏枯、外购电受限,午晚双峰可能逼近供电能力边界。即便聚合可调达 {cap} 万千瓦,在极端日仍属边际调节量级;建议将 {topCity} 列为重点盯防,启动有序用电预案与需求响应的双轨准备,守住保供底线。"
  },
  {
    id: "scn-summer-dispatch-08",
    dom: "scenario",
    topic: "调度建议",
    tags: ["scene:summer", "coverage:high", "status:ok"],
    text: "面向{scene}尖峰时段,建议对覆盖的 {covUsers} 户分级编组:工商业可中断负荷作首选削峰资源、居民空调负荷作温和邀约补充,在预测尖峰前 2~4 小时下发预告、峰前 1 小时确认,避免临时调用造成响应不达预期。{cap} 万千瓦能力按梯度逐档释放更稳妥。"
  },

  /* ============ winter 迎峰度冬(保供重点) ============ */
  {
    id: "scn-winter-cov-09",
    dom: "scenario",
    topic: "覆盖态势",
    tags: ["scene:winter", "coverage:high", "status:ok"],
    text: "{scene}范围内已覆盖 {covUsers} 户,{topCity} 为采暖负荷集中区。冬季电采暖与热泵负荷在早晚低温时段集中爬坡,该覆盖规模为度冬保供提供了可观测的需求侧调节基础,建议纳入冬季尖峰削峰与填谷双向调节的资源池统筹。"
  },
  {
    id: "scn-winter-cov-10",
    dom: "scenario",
    topic: "覆盖态势",
    tags: ["scene:winter", "coverage:low", "status:warn"],
    text: "{scene}当前覆盖 {covUsers} 户,规模偏低。迎峰度冬同为全年保供硬仗,低温时段采暖刚需弹性小、可压减空间天然有限,薄覆盖更难形成有效调节量,建议优先在采暖负荷重心扩面,并对缺口做火电顶峰与外来电预案兜底。"
  },
  {
    id: "scn-winter-cap-11",
    dom: "scenario",
    topic: "可调能力适配",
    tags: ["scene:winter", "coverage:high", "status:ok"],
    text: "{scene}聚合可调能力约 {cap} 万千瓦,与冬季早高峰(采暖+生产复工叠加)曲线契合。建议将其作为度冬早晚双峰的预备调节资源,但须注意冬季可中断深度普遍小于夏季——采暖中断直接影响用户体感,邀约时段与时长应从严设定。"
  },
  {
    id: "scn-winter-cap-12",
    dom: "scenario",
    topic: "可调能力适配",
    tags: ["scene:winter", "coverage:low", "status:warn"],
    text: "{scene}测算可调 {cap} 万千瓦,但低温刚需下居民采暖几乎不可中断,真正可调度部分集中在工商业柔性负荷与蓄热式设备的时段平移。研判应剔除采暖刚性部分后再评估有效可调量,避免高估度冬响应能力。"
  },
  {
    id: "scn-winter-hit-13",
    dom: "scenario",
    topic: "天气命中",
    tags: ["scene:winter", "hit:real", "status:ok"],
    text: "{scene}已命中 {hitDays} 天真实低温实绩日,基于历史同等寒冷天气的实际负荷与响应回算,能力估计具备实绩支撑,可信度较高。建议以此校准度冬响应基线,优先采信真实历史表现而非经验默认值。"
  },
  {
    id: "scn-winter-hit-14",
    dom: "scenario",
    topic: "天气命中",
    tags: ["scene:winter", "hit:fallback", "status:warn"],
    text: "{scene}有效低温实绩仅 {hitDays} 天,标称可调 {cap} 万千瓦为回退固定值,非实测实绩。须明确披露其兜底属性:它给出的是典型寒冷工况下的预期量级而非保证值。度冬保供责任重大,实际调度应以实时负荷监测和短临预测滚动修正。"
  },
  {
    id: "scn-winter-risk-15",
    dom: "scenario",
    topic: "风险研判",
    tags: ["scene:winter", "coverage:high", "status:risk"],
    text: "{scene}若遇强寒潮叠加新能源出力骤降(风光双低)、采暖负荷创新高,系统可能出现早高峰顶峰能力紧张。聚合 {cap} 万千瓦虽可缓解,但在极端低温日仅为边际补充;建议对 {topCity} 加密监视,提前激活有序用电与需求响应预案,确保民生采暖供电不受冲击。"
  },
  {
    id: "scn-winter-dispatch-16",
    dom: "scenario",
    topic: "调度建议",
    tags: ["scene:winter", "coverage:high", "status:ok"],
    text: "{scene}调度建议遵循'保民生、调工商'原则:对 {covUsers} 户中工商业可调与蓄热负荷优先安排时段平移,居民采暖仅作温和填谷不作硬性削峰。早高峰前完成资源预告确认,{cap} 万千瓦按需分档投入,严防一次性大幅压减引发用户侧投诉与体感风险。"
  },

  /* ============ heat 高温 ============ */
  {
    id: "scn-heat-cov-17",
    dom: "scenario",
    topic: "覆盖态势",
    tags: ["scene:heat", "coverage:high", "status:ok"],
    text: "{scene}预警下,可观测覆盖达 {covUsers} 户,{topCity} 降温负荷攀升最快。高温直接驱动空调负荷,覆盖面越广、对午后尖峰的可观测度越高,建议据此动态刷新该地市的需求响应可邀约资源清单。"
  },
  {
    id: "scn-heat-cap-18",
    dom: "scenario",
    topic: "可调能力适配",
    tags: ["scene:heat", "coverage:high", "status:ok"],
    text: "{scene}下聚合可调约 {cap} 万千瓦,主要来自空调温控的小幅上调与工商业错峰。气温每升高 1℃ 降温负荷显著抬升,该能力宜用于午后 13~17 时尖峰段的精准削峰,响应窗口短、见效快,适合作为温度驱动型快速调节资源。"
  },
  {
    id: "scn-heat-cap-19",
    dom: "scenario",
    topic: "可调能力适配",
    tags: ["scene:heat", "coverage:low", "status:warn"],
    text: "{scene}测算可调 {cap} 万千瓦,但持续高温会削弱用户压减意愿:体感越热,空调上调容忍度越低。建议对连续高温日的可调能力做衰减修正,不宜按首日响应率外推后续各日。"
  },
  {
    id: "scn-heat-hit-20",
    dom: "scenario",
    topic: "天气命中",
    tags: ["scene:heat", "hit:real", "status:ok"],
    text: "{scene}匹配到 {hitDays} 天真实高温实绩,能力估计有实测温度-负荷响应支撑,可信度高。建议以真实实绩为准刻画温度敏感性曲线,用于后续高温日的负荷预测与响应预估。"
  },
  {
    id: "scn-heat-hit-21",
    dom: "scenario",
    topic: "天气命中",
    tags: ["scene:heat", "hit:fallback", "status:warn"],
    text: "{scene}未取得足量高温实绩(命中 {hitDays} 天),{cap} 万千瓦为回退固定值。须如实标注其为经验估计而非实测响应,仅供量级参考,实际尖峰削峰应以当日实时负荷与短临预测为准。"
  },
  {
    id: "scn-heat-risk-22",
    dom: "scenario",
    topic: "风险研判",
    tags: ["scene:heat", "coverage:high", "status:risk"],
    text: "{scene}红色预警若持续多日,空调负荷累积叠加设备高温降容,配网局部重过载风险上升。{topCity} 应重点排查配变与线路裕度,聚合 {cap} 万千瓦可缓解系统尖峰,但解决不了局部配网卡口,需配网侧同步加强运维。"
  },
  {
    id: "scn-heat-dispatch-23",
    dom: "scenario",
    topic: "调度建议",
    tags: ["scene:heat", "coverage:high", "status:ok"],
    text: "{scene}调度建议聚焦午后尖峰:对 {covUsers} 户空调负荷采用温控小步上调(如设定值+1~2℃)实现无感削峰,配合工商业自愿错峰,{cap} 万千瓦分时段释放。优先采用对用户体感影响小的柔性手段,保障响应可持续。"
  },

  /* ============ cold 低温/寒潮 ============ */
  {
    id: "scn-cold-cov-24",
    dom: "scenario",
    topic: "覆盖态势",
    tags: ["scene:cold", "coverage:high", "status:ok"],
    text: "{scene}影响范围覆盖 {covUsers} 户,{topCity} 采暖负荷上冲最显著。低温寒潮推高电采暖刚需,覆盖面为研判早高峰顶峰压力提供观测基础,建议结合寒潮路径动态更新各地市负荷预警等级。"
  },
  {
    id: "scn-cold-cap-25",
    dom: "scenario",
    topic: "可调能力适配",
    tags: ["scene:cold", "coverage:high", "status:warn"],
    text: "{scene}下聚合可调约 {cap} 万千瓦,但寒潮中采暖负荷刚性极强、可中断空间被大幅压缩。该能力更适合用于谷段蓄热填谷而非峰段硬削,研判时应区分'可平移'与'可削减'两类,避免对寒潮日削峰能力的过度乐观。"
  },
  {
    id: "scn-cold-cap-26",
    dom: "scenario",
    topic: "可调能力适配",
    tags: ["scene:cold", "coverage:low", "status:warn"],
    text: "{scene}可调 {cap} 万千瓦且覆盖偏薄,在寒潮顶峰时段贡献有限。低温叠加新能源出力低迷易形成供需双向收紧,建议把该资源定位为辅助性边际调节,主力顶峰仍依赖常规电源与跨区支援。"
  },
  {
    id: "scn-cold-hit-27",
    dom: "scenario",
    topic: "天气命中",
    tags: ["scene:cold", "hit:real", "status:ok"],
    text: "{scene}命中 {hitDays} 天真实寒潮实绩日,基于历史同强度低温的实际负荷回算,能力估计具实绩支撑。建议优先采信,用于校准寒潮场景的采暖负荷弹性与响应基线。"
  },
  {
    id: "scn-cold-hit-28",
    dom: "scenario",
    topic: "天气命中",
    tags: ["scene:cold", "hit:fallback", "status:warn"],
    text: "{scene}未命中足量寒潮实绩(命中 {hitDays} 天),{cap} 万千瓦为回退固定值。寒潮属低频极端事件,历史样本天然稀疏,该估计仅代表经验量级,务必披露其兜底属性,实际研判以滚动短临预测为主。"
  },
  {
    id: "scn-cold-risk-29",
    dom: "scenario",
    topic: "风险研判",
    tags: ["scene:cold", "coverage:high", "status:risk"],
    text: "{scene}极端低温叠加风光出力骤减时,早高峰可能逼近平衡红线,且采暖负荷难以让渡。聚合 {cap} 万千瓦只能边际缓解,{topCity} 须提前部署有序用电预案、保障民生采暖优先级,防止顶峰时段被动拉限电。"
  },
  {
    id: "scn-cold-dispatch-30",
    dom: "scenario",
    topic: "调度建议",
    tags: ["scene:cold", "coverage:high", "status:ok"],
    text: "{scene}调度建议以填谷为主、削峰为辅:引导 {covUsers} 户中蓄热式电采暖在夜间谷段充热、错开早高峰,工商业柔性负荷适度后移。{cap} 万千瓦优先用于平移而非压减,坚守不影响居民取暖体感的底线。"
  },

  /* ============ storm 暴雨内涝(样本稀疏) ============ */
  {
    id: "scn-storm-cov-31",
    dom: "scenario",
    topic: "覆盖态势",
    tags: ["scene:storm", "coverage:low", "status:warn"],
    text: "{scene}影响区当前可观测覆盖 {covUsers} 户。暴雨内涝场景下负荷规律性差、且伴随设备进水停电风险,覆盖数据更多用于灾情态势观测而非常规调节研判,建议结合配网停电信息交叉印证覆盖的真实在网状态。"
  },
  {
    id: "scn-storm-cap-32",
    dom: "scenario",
    topic: "可调能力适配",
    tags: ["scene:storm", "coverage:low", "status:warn"],
    text: "{scene}测算可调 {cap} 万千瓦,但暴雨内涝以保供保运为第一要务,需求响应调节并非主线。该能力研判意义有限,应让位于排涝保电、设备防淹与快速复电,可调资源仅作应急编组的候补。"
  },
  {
    id: "scn-storm-hit-33",
    dom: "scenario",
    topic: "天气命中",
    tags: ["scene:storm", "hit:fallback", "status:warn"],
    text: "{scene}属低频强对流-强降水事件,历史实绩样本极稀疏,本次命中仅 {hitDays} 天,{cap} 万千瓦基本依赖回退固定值。须明确:此场景的能力估计置信度低,不宜作为定量调度依据,仅供态势量级感知。"
  },
  {
    id: "scn-storm-hit-34",
    dom: "scenario",
    topic: "天气命中",
    tags: ["scene:storm", "hit:real", "status:warn"],
    text: "{scene}即便命中 {hitDays} 天真实降水实绩,因暴雨内涝下负荷受停电、停产、转移用电等多重扰动,实绩离散度大,单纯回算所得能力波动剧烈。建议对该实绩做异常剔除后审慎使用,不可简单线性外推。"
  },
  {
    id: "scn-storm-risk-35",
    dom: "scenario",
    topic: "风险研判",
    tags: ["scene:storm", "coverage:low", "status:risk"],
    text: "{scene}核心风险在配电侧:水浸导致配变、电缆分支箱故障停电,负荷被动脱网而非主动可调。{topCity} 低洼区应重点防范,虚拟电厂可调能力 {cap} 万千瓦对此类故障无能为力,研判须明确把它与保供保电严格区分。"
  },
  {
    id: "scn-storm-dispatch-36",
    dom: "scenario",
    topic: "调度建议",
    tags: ["scene:storm", "coverage:low", "status:warn"],
    text: "{scene}调度重心是应急而非优化:建议暂停常规需求响应邀约,转为配合防汛保电,利用覆盖的 {covUsers} 户用电状态辅助研判停送电范围。可调 {cap} 万千瓦保留为灾后恢复期的填谷-错峰备用,不在灾时主动调用。"
  },
  {
    id: "scn-storm-datalimit-37",
    dom: "scenario",
    topic: "数据局限",
    tags: ["scene:storm", "hit:fallback", "status:warn"],
    text: "需提示:{missCity} 等地暂缺细粒度天气接入,{scene}研判在该地只能依赖回退值与邻近站点外推,空间代表性弱。暴雨具强局地性,缺数据地市的内涝研判应结合气象部门预警与现场上报,系统结论仅作补充参考。"
  },

  /* ============ freeze 冰冻雨雪(样本稀疏) ============ */
  {
    id: "scn-freeze-cov-38",
    dom: "scenario",
    topic: "覆盖态势",
    tags: ["scene:freeze", "coverage:low", "status:warn"],
    text: "{scene}覆盖 {covUsers} 户。冰冻雨雪兼具低温采暖拉升与线路覆冰停电双重特征,覆盖数据需与覆冰监测、停电信息联用方能准确反映在网负荷,单看覆盖户数易高估可调基础。"
  },
  {
    id: "scn-freeze-cap-39",
    dom: "scenario",
    topic: "可调能力适配",
    tags: ["scene:freeze", "coverage:low", "status:warn"],
    text: "{scene}测算可调 {cap} 万千瓦,但冰冻下采暖刚需顶格、且部分线路因覆冰退出运行,实际可调度容量被两头挤压。研判应把此能力视为强约束下的有限补充,优先服务于不影响民生取暖的谷段调节。"
  },
  {
    id: "scn-freeze-hit-40",
    dom: "scenario",
    topic: "天气命中",
    tags: ["scene:freeze", "hit:fallback", "status:warn"],
    text: "{scene}为典型低频灾害,历史实绩样本稀疏,本次仅命中 {hitDays} 天,{cap} 万千瓦多由回退固定值给出。务必诚实披露其经验属性:它不是冰冻实况下的实测响应,定量结论的不确定性显著高于度夏度冬常规场景。"
  },
  {
    id: "scn-freeze-hit-41",
    dom: "scenario",
    topic: "天气命中",
    tags: ["scene:freeze", "hit:real", "status:warn"],
    text: "{scene}命中 {hitDays} 天真实冰冻实绩较为难得,可用于刻画极端低温叠加覆冰的负荷形态,但因样本量小、个例特征强,建议作为参考案例而非统计基线,使用时标注其单点代表性的局限。"
  },
  {
    id: "scn-freeze-risk-42",
    dom: "scenario",
    topic: "风险研判",
    tags: ["scene:freeze", "coverage:low", "status:risk"],
    text: "{scene}主要风险是输配电线路覆冰舞动、断线跳闸引发大面积停电,叠加采暖负荷高位,系统与配网双重承压。{topCity} 山区线路尤需盯防,聚合 {cap} 万千瓦对覆冰故障无缓解作用,研判须把保线路、保供电置于首位。"
  },
  {
    id: "scn-freeze-dispatch-43",
    dom: "scenario",
    topic: "调度建议",
    tags: ["scene:freeze", "coverage:low", "status:warn"],
    text: "{scene}调度建议以保供为纲:配合融冰除冰与故障抢修,暂缓常规需求响应。对 {covUsers} 户的用电监测用于辅助判断停送电与负荷转供,可调 {cap} 万千瓦留作灾后恢复期的有序填谷资源,灾时不宜叠加调节扰动。"
  },
  {
    id: "scn-freeze-datalimit-44",
    dom: "scenario",
    topic: "数据局限",
    tags: ["scene:freeze", "hit:fallback", "status:warn"],
    text: "提示:{missCity} 缺乏本地天气与覆冰观测接入,{scene}在该地市的研判依赖回退值,代表性不足。冰冻具明显海拔与地形分异,缺数据地市务必结合现场覆冰巡视与气象预警判断,不可单凭系统回退结论决策。"
  },

  /* ============ gale 强对流大风(样本稀疏) ============ */
  {
    id: "scn-gale-cov-45",
    dom: "scenario",
    topic: "覆盖态势",
    tags: ["scene:gale", "coverage:low", "status:warn"],
    text: "{scene}覆盖 {covUsers} 户。强对流大风对负荷的直接拉动弱,主要威胁是杆塔倒断、异物短路致停电,覆盖数据更适合用于灾后停电范围辅助研判,而非常规可调能力评估。"
  },
  {
    id: "scn-gale-cap-46",
    dom: "scenario",
    topic: "可调能力适配",
    tags: ["scene:gale", "coverage:low", "status:warn"],
    text: "{scene}测算可调 {cap} 万千瓦,但强对流来去急、影响以故障停电为主,需求响应调节窗口与意义都很有限。研判应明确该能力在此场景下处于次要地位,主线是防风加固与快速复电。"
  },
  {
    id: "scn-gale-hit-47",
    dom: "scenario",
    topic: "天气命中",
    tags: ["scene:gale", "hit:fallback", "status:warn"],
    text: "{scene}属强局地、短历时事件,可匹配实绩极少,本次命中 {hitDays} 天,{cap} 万千瓦基本为回退固定值。须诚实标注:该估计仅供量级参考,强对流场景下任何定量响应结论都应低权重看待。"
  },
  {
    id: "scn-gale-hit-48",
    dom: "scenario",
    topic: "天气命中",
    tags: ["scene:gale", "hit:real", "status:warn"],
    text: "{scene}即使命中 {hitDays} 天实绩,大风导致的负荷波动多由停电而非主动响应造成,回算能力意义被污染。建议剔除停电时段后再评估,且明确单次过程不足以支撑统计性结论。"
  },
  {
    id: "scn-gale-risk-49",
    dom: "scenario",
    topic: "风险研判",
    tags: ["scene:gale", "coverage:low", "status:risk"],
    text: "{scene}核心风险为瞬时大风致输配电设施损毁与新能源场站脱网,可能短时冲击系统平衡。{topCity} 沿海及风口区应重点防范,聚合 {cap} 万千瓦无法应对突发故障型缺口,研判须聚焦设备防风与应急抢修而非需求侧调节。"
  },
  {
    id: "scn-gale-dispatch-50",
    dom: "scenario",
    topic: "调度建议",
    tags: ["scene:gale", "coverage:low", "status:warn"],
    text: "{scene}调度建议:预警期加强场站与线路巡防,暂停非必要需求响应邀约。利用 {covUsers} 户用电状态辅助锁定停电片区,可调 {cap} 万千瓦作为灾后负荷恢复阶段的调节储备,过程中不主动投放。"
  },
  {
    id: "scn-gale-datalimit-51",
    dom: "scenario",
    topic: "数据局限",
    tags: ["scene:gale", "hit:fallback", "status:warn"],
    text: "提示:{missCity} 暂未接入风速实测,{scene}研判只能借助回退值与区域预警,空间精度低。强对流尺度小、突发性强,缺数据地市应以气象雷达短临与现场观测为主,系统结论仅作旁证。"
  },

  /* ============ holiday 节假日(用电规律变化,非极端天气) ============ */
  {
    id: "scn-holiday-cov-52",
    dom: "scenario",
    topic: "覆盖态势",
    tags: ["scene:holiday", "coverage:high", "status:ok"],
    text: "{scene}期间,覆盖 {covUsers} 户的用电结构发生规律性切换:工商业生产负荷回落、居民与商业服务负荷上升,{topCity} 等人口流入地居民负荷更突出。覆盖数据可用于刻画节假日负荷重心的空间转移,辅助安排检修与运行方式。"
  },
  {
    id: "scn-holiday-cov-53",
    dom: "scenario",
    topic: "覆盖态势",
    tags: ["scene:holiday", "coverage:low", "status:warn"],
    text: "{scene}覆盖 {covUsers} 户偏少,叠加人口流动导致的负荷迁移,基于现有覆盖的负荷画像代表性下降。建议在研判节假日负荷时引入流动人口与商业开门率等外部信息,避免以平日覆盖结构直接套用节假日。"
  },
  {
    id: "scn-holiday-cap-54",
    dom: "scenario",
    topic: "可调能力适配",
    tags: ["scene:holiday", "coverage:high", "status:ok"],
    text: "{scene}整体负荷水平通常低于工作日,系统供需相对宽松,聚合可调 {cap} 万千瓦的削峰必要性下降、填谷价值上升。建议把节假日可调资源重点用于消纳富余新能源、平抑午间光伏大发引起的净负荷低谷。"
  },
  {
    id: "scn-holiday-cap-55",
    dom: "scenario",
    topic: "可调能力适配",
    tags: ["scene:holiday", "coverage:low", "status:warn"],
    text: "{scene}可调 {cap} 万千瓦,但节假日工商业可中断负荷大量停产、本就处于低位,以平日基线测算会高估可调度量。研判应改用节假日专属基线,剔除已停产负荷,得到更真实的可调空间。"
  },
  {
    id: "scn-holiday-hit-56",
    dom: "scenario",
    topic: "天气命中",
    tags: ["scene:holiday", "hit:real", "status:ok"],
    text: "{scene}并非天气驱动事件,'命中'在此指匹配到 {hitDays} 个历史同类节假日样本。基于真实历史节假日负荷回算,可较好刻画其特有的负荷形态,建议优先采信同节日历史实绩而非普通工作日模板。"
  },
  {
    id: "scn-holiday-hit-57",
    dom: "scenario",
    topic: "天气命中",
    tags: ["scene:holiday", "hit:fallback", "status:warn"],
    text: "{scene}若历史同类节假日样本不足(命中 {hitDays} 个),{cap} 万千瓦由回退固定值给出。须说明:节假日负荷受调休安排、节日类型差异影响大,回退值的适配性弱于天气场景,建议结合当年具体放假与调休安排人工校正。"
  },
  {
    id: "scn-holiday-risk-58",
    dom: "scenario",
    topic: "风险研判",
    tags: ["scene:holiday", "coverage:high", "status:warn"],
    text: "{scene}风险点不在尖峰缺供,而在低谷调峰:工业负荷骤降叠加新能源大发,午间净负荷可能过低,带来调峰下行压力与电压偏高问题。{topCity} 旅游热点区还需关注短时商业负荷脉冲,研判口径应区别于迎峰保供。"
  },
  {
    id: "scn-holiday-dispatch-59",
    dom: "scenario",
    topic: "调度建议",
    tags: ["scene:holiday", "coverage:high", "status:ok"],
    text: "{scene}调度建议转向填谷与新能源消纳:引导 {covUsers} 户中可平移负荷向午间光伏大发时段集中,{cap} 万千瓦优先用于抬升净负荷低谷而非削峰。同时利用负荷宽松窗口安排设备检修,实现保供与运维的节奏切换。"
  },
  {
    id: "scn-holiday-datalimit-60",
    dom: "scenario",
    topic: "数据局限",
    tags: ["scene:holiday", "hit:fallback", "status:warn"],
    text: "提示:{scene}叠加 {missCity} 等地样本稀疏与人口大幅流动,负荷预测与可调研判的不确定性上升。建议明确披露节假日基线的局限性——它受年份、调休、节日属性多重影响,系统结论应作为参考并辅以人工研判修正。"
  }

];
