/**
 * Лекарственные взаимодействия (drug–drug interactions).
 * Реестр RULES описывает комбинации веществ, их тип (синергия, антагонизм, антидот, коррекция),
 * уровень опасности и пояснение. Числовые модификаторы для моделей возвращает interactionMods.
 * Модуль не зависит от DOM; при отсутствии комбинаций возвращает пустые списки и нули.
 */
import { hill } from './kinetics.js';
import { drugOccupancy } from './drugKit.js';
import { cyanideBlock, fluorideTox, oxalateTox } from './cellKit.js';

const pct = (x) => Math.round(x * 100);
// Клетки и камеры, где действуют общие механизмы тяжёлых металлов, фторида и селена
const METAL_TARGETS = ['neuron', 'cardiomyocyte', 'hepatocyte', 'erythrocyte', 'immune', 'plant', 'bacteria', 'yeast', 'hemodynamics'];
// Клетки, зависящие от гликолиза (мишень оксалата), и камеры с pH-буфером
const GLYCOLYSIS_TARGETS = ['neuron', 'cardiomyocyte', 'hepatocyte', 'erythrocyte', 'hemodynamics'];

/**
 * Числовые модификаторы взаимодействий (для шага моделей).
 * cnsSyn — этанол × диазепам (аддитивное угнетение ЦНС);
 * dzCaf — ослабление действия диазепама кофеином (0…0,5);
 * cardioSyn — пропранолол × верапамил (аддитивная кардиодепрессия);
 * bbDig — пропранолол × дигоксин (аддитивная брадикардия);
 * morEth / morDz — опиоид × этанол / диазепам (аддитивное угнетение ЦНС);
 * bbCoc — пропранолол × кокаин (неоппонированная α₁-вазоконстрикция);
 * cocEth — этанол × кокаин (кокаэтилен, кардиотоксичность);
 * chloram — аммиак × гипохлорит (токсичные хлорамины).
 */
export function interactionMods(m = {}) {
  const o = drugOccupancy(m);
  return {
    cnsSyn: hill(m.ethanol || 0, 30000, 1.2) * o.dz,
    dzCaf: 0.5 * hill(m.caffeine || 0, 25, 1),
    cardioSyn: o.bb * o.ccb,
    bbDig: o.bb * o.dig,
    morEth: hill(m.ethanol || 0, 15000, 1) * o.mor,
    morDz: o.dz * o.mor,
    bbCoc: o.bb * o.coc,
    cocEth: o.coc * hill(m.ethanol || 0, 5000, 1),
    chloram: hill(m.ammonia || 0, 300, 1) * hill(m.hypochlorite || 0, 100, 1),
  };
}

/**
 * Правила взаимодействий. active(m, o, s, target); text(m, o, s, target).
 * kind: 'synergy' | 'risk' | 'antagonism' | 'antidote' | 'correction'.
 */
const RULES = [
  {
    id: 'bb_ccb', targets: ['cardiomyocyte', 'hemodynamics'], kind: 'synergy', level: 'danger',
    active: (m, o) => o.bb > 0.25 && o.ccb > 0.25,
    title: 'Пропранолол + верапамил',
    text: (m, o, s, t) => `аддитивное угнетение сердца и сосудов (β-блокада ${pct(o.bb)} %, блокада Ca²⁺-каналов ${pct(o.ccb)} %): брадикардия, падение сократимости и АД${
      t === 'hemodynamics' ? ' — риск тяжёлой гипотензии' : ' — риск недостаточности кровообращения'}`,
  },
  {
    id: 'bb_dig', targets: ['cardiomyocyte', 'hemodynamics'], kind: 'risk', level: 'warn',
    active: (m, o) => o.bb > 0.25 && o.dig > 0.2,
    title: 'Пропранолол + дигоксин',
    text: (m, o) => `аддитивная брадикардия: β-блокада (${pct(o.bb)} %) суммируется с вагусным действием дигоксина (${pct(o.dig)} %)`,
  },
  {
    id: 'dig_verap', targets: ['cardiomyocyte', 'hemodynamics'], kind: 'synergy', level: 'danger',
    active: (m, o) => o.ccb > 0.2 && (m.digoxin || 0) > 0.005,
    title: 'Дигоксин + верапамил',
    text: (m, o) => `верапамил ингибирует P-гликопротеин: эффективная концентрация дигоксина выросла в ${(1 + 0.8 * o.ccb).toFixed(2)} раза (${
      (m.digoxin || 0).toFixed(2)} → ${((m.digoxin || 0) * (1 + 0.8 * o.ccb)).toFixed(2)} мкМ) — риск дигиталисной интоксикации`,
  },
  {
    id: 'dig_furo', targets: ['cardiomyocyte', 'hemodynamics'], kind: 'synergy', level: 'danger',
    active: (m, o) => o.hypoK > 0.2 && (m.digoxin || 0) > 0.005,
    title: 'Дигоксин + фуросемид',
    text: (m, o) => `гипокалиемия от петлевого диуретика (${pct(o.hypoK)} %) усиливает связывание дигоксина с Na⁺/K⁺-АТФазой: эффективная концентрация выросла в ${
      (1 + o.hypoK).toFixed(2)} раза — риск дигиталисной интоксикации (корригируется калием)`,
  },
  {
    id: 'furo_k', targets: ['cardiomyocyte', 'hemodynamics'], kind: 'correction', level: 'good',
    active: (m, o) => o.furo > 0.2 && hill(m.potassium || 0, 3000, 2) > 0.5,
    title: 'Фуросемид + калий',
    text: (m) => `добавленный K⁺ (${((m.potassium || 0) / 1000).toFixed(1)} мМ) восполняет потери калия при диурезе — гипокалиемия не развивается, токсичность дигоксина не усиливается`,
  },
  {
    id: 'furo_asa', targets: ['hemodynamics'], kind: 'antagonism', level: 'warn',
    active: (m, o) => o.furo > 0.2 && o.asa > 0.15,
    title: 'Фуросемид + аспирин',
    text: (m, o) => `аспирин подавляет ЦОГ-зависимый синтез почечных простагландинов (${pct(o.asa)} %) — диуретическое действие фуросемида ослаблено на ${pct(0.45 * o.asa)} %`,
  },
  {
    id: 'sil_ntg', targets: ['hemodynamics'], kind: 'synergy', level: 'danger',
    active: (m, o) => o.sil > 0.08 && o.ntg > 0.03,
    title: 'Силденафил + нитроглицерин',
    text: (m, o) => `ингибитор ФДЭ5 (${pct(o.sil)} %) блокирует распад цГМФ, а NO-донор (${pct(o.ntg)} %) усиливает его синтез — аддитивная вазодилатация и тяжёлая гипотензия (абсолютное противопоказание)`,
  },
  {
    id: 'strep_furo', targets: ['hemodynamics'], kind: 'risk', level: 'warn',
    active: (m, o) => o.strep > 0.1 && o.furo > 0.2,
    title: 'Стрептомицин + фуросемид',
    text: () => 'аминогликозид + петлевой диуретик: ото- и нефротоксичность суммируются (почка и внутреннее ухо в модели не представлены — предупреждение)',
  },
  {
    id: 'eth_dz', targets: ['neuron'], kind: 'synergy', level: 'danger',
    active: (m, o) => hill(m.ethanol || 0, 15000, 1) > 0.2 && o.dz > 0.15,
    title: 'Этанол + диазепам',
    text: (m, o) => `аддитивное угнетение ЦНС: этанол ${((m.ethanol || 0) / 1000).toFixed(0)} мМ + GABA_A-модулятор (${pct(o.dz)} %) → глубокая седация, угнетение возбудимости нейрона`,
  },
  {
    id: 'caf_dz', targets: ['neuron'], kind: 'antagonism', level: 'info',
    active: (m, o) => hill(m.caffeine || 0, 25, 1) > 0.2 && o.dz > 0.15,
    title: 'Кофеин + диазепам',
    text: (m) => `кофеин блокирует аденозиновые A₁-рецепторы (${pct(hill(m.caffeine || 0, 25, 1))} %) и ослабляет тормозное действие диазепама: седация снижена на ${pct(0.5 * hill(m.caffeine || 0, 25, 1))} %`,
  },
  {
    id: 'eth_apap', targets: ['hepatocyte'], kind: 'synergy', level: 'danger',
    active: (m) => hill(m.ethanol || 0, 5000, 1) > 0.2 && (m.paracetamol || 0) > 20,
    title: 'Этанол + парацетамол',
    text: (m, o, s) => `этанол индуцирует CYP2E1 (${pct(hill(m.ethanol || 0, 15000, 1))} %): скорость образования NAPQI выше в ${
      ((0.4 + (s.cyp ?? 0.3)) / 0.7).toFixed(2)} раза — гепатотоксичность парацетамола растёт`,
  },
  {
    id: 'nac_apap', targets: ['hepatocyte'], kind: 'antidote', level: 'good',
    active: (m, o, s) => (m.nac || 0) > 20 && ((m.paracetamol || 0) > 0.1 || (s.apapInjury || 0) > 0.01 || (s.gsh ?? 1) < 0.95),
    title: 'NAC + парацетамол',
    text: (m, o, s) => `N-ацетилцистеин — антидот: глутатион ${pct(s.gsh ?? 1)} %, связывание NAPQI с GSH снижено на 70 %, ROS обезвреживаются`,
  },
  {
    id: 'adr_bb', targets: ['cardiomyocyte', 'hemodynamics'], kind: 'antagonism', level: 'warn',
    active: (m, o) => o.bb > 0.25 && (m.adrenaline || 0) > 0.2,
    title: 'Адреналин + пропранолол',
    text: (m, o, s, t) => (t === 'cardiomyocyte'
      ? `β₁-блокада (${pct(o.bb)} %) конкурентно снимает тахикардию и аритмогенное действие адреналина`
      : `β₂-блокада (${pct(o.bb)} %) снимает вазодилатацию адреналина — преобладает α₁-вазоконстрикция; ЧСС снижена, но АД может оставаться высоким`),
  },
  {
    id: 'paraxon_pam', targets: ['neuron'], kind: 'antidote', level: 'good',
    active: (m) => (m.paraxon || 0) > 0.005 && (m.pralidoxime || 0) > 0.5,
    title: 'Параоксон + пралидоксим',
    text: (m, o) => `пралидоксим реактивирует ацетилхолинэстеразу (${pct(hill(m.pralidoxime || 0, 5, 1))} %): фосфат отщепляется от активного центра; остаточная блокада АХЭ ${pct(o.acheBlock)} %`,
  },
  {
    id: 'flum_dz', targets: ['neuron'], kind: 'antidote', level: 'good',
    active: (m) => (m.diazepam || 0) > 0.01 && (m.flumazenil || 0) > 0.01,
    title: 'Диазепам + флумазенил',
    text: (m, o) => `флумазенил конкурентно вытесняет диазепам из бензодиазепиновых сайтов GABA_A (${pct(o.flum)} %): седация снята, возбудимость нейрона восстанавливается`,
  },
  {
    id: 'methanol_ethanol', targets: ['hepatocyte'], kind: 'antidote', level: 'good',
    active: (m) => (m.methanol || 0) > 500 && (m.ethanol || 0) > 2000,
    title: 'Метанол + этанол',
    text: (m, o, s) => `этанол конкурирует с метанолом за АДГ (сродство выше): окисление метанола и образование формиата (${Math.round(s.formate || 0)} мкМ) подавлены — этанол как антидот`,
  },
  {
    id: 'cyanide_thio', targets: ['neuron', 'cardiomyocyte', 'hemodynamics', 'hepatocyte'], kind: 'antidote', level: 'good',
    active: (m) => (m.cyanide || 0) > 0.5 && (m.sodium_thiosulfate || 0) > 50,
    title: 'Цианид + тиосульфат натрия',
    text: (m) => `роданеза переводит CN⁻ в тиоцианат: эффективная концентрация цианида снижена в ${(1 + 19 * hill(m.sodium_thiosulfate || 0, 50, 1)).toFixed(1)} раза, блокада комплекса IV — ${pct(cyanideBlock(m))} %`,
  },
  {
    id: 'nitrite_mb', targets: ['erythrocyte'], kind: 'antidote', level: 'good',
    active: (m, o, s) => (m.methylene_blue || 0) > 0.05 && ((m.nitrite || 0) > 5 || (m.nitroglycerin || 0) > 1 || (s.mHb || 0) > 0.03),
    title: 'Метиленовый синий + MetHb',
    text: (m, o, s) => `метиленовый синий ускоряет NADPH-зависимое восстановление MetHb (сейчас ${pct(s.mHb || 0)} %) до Hb — антидот метгемоглобинемии`,
  },
  {
    id: 'mor_nal', targets: ['neuron', 'hemodynamics'], kind: 'antidote', level: 'good',
    active: (m) => (m.morphine || 0) > 0.005 && (m.naloxone || 0) > 0.005,
    title: 'Морфин + налоксон',
    text: (m, o, s, t) => `налоксон конкурентно вытесняет морфин из μ-опиоидных рецепторов (занято ${pct(o.nal)} %): опиоидное торможение снято${
      t === 'hemodynamics' ? ' — ЧСС и АД восстанавливаются' : ', возбудимость нейрона возвращается'}`,
  },
  {
    id: 'mor_eth', targets: ['neuron'], kind: 'synergy', level: 'danger',
    active: (m, o) => hill(m.ethanol || 0, 10000, 1) > 0.2 && o.mor > 0.2,
    title: 'Этанол + морфин',
    text: (m, o) => `аддитивное угнетение ЦНС: этанол ${((m.ethanol || 0) / 1000).toFixed(0)} мМ + агонист μ-опиоидных рецепторов (${pct(o.mor)} %) → глубокое торможение нейрона, в организме — риск остановки дыхания`,
  },
  {
    id: 'mor_dz', targets: ['neuron'], kind: 'synergy', level: 'danger',
    active: (m, o) => o.dz > 0.15 && o.mor > 0.2,
    title: 'Диазепам + морфин',
    text: (m, o) => `GABA_A-модулятор (${pct(o.dz)} %) суммируется с опиоидным торможением (${pct(o.mor)} %): аддитивное угнетение ЦНС`,
  },
  {
    id: 'dmsa_metals', targets: METAL_TARGETS, kind: 'antidote', level: 'good',
    active: (m) => (m.dmsa || 0) > 5 && ((m.cadmium || 0) > 1 || (m.lead || 0) > 0.5 || (m.mercury || 0) > 0.05 || (m.arsenic || 0) > 0.2),
    title: 'DMSA + тяжёлые металлы',
    text: (m) => `сукцимер (DMSA ${Math.round(m.dmsa || 0)} мкМ) хелатирует Pb²⁺/Hg²⁺/As³⁺/Cd²⁺: свободная концентрация металлов снижена в ${
      (1 + 4 * hill(m.dmsa || 0, 50, 1)).toFixed(1)} раза — глутатион и тиоловые ферменты защищены`,
  },
  {
    id: 'hg_se', targets: METAL_TARGETS, kind: 'antagonism', level: 'good',
    active: (m) => (m.mercury || 0) > 0.1 && hill(m.selenium || 0, 0.3, 1) > 0.2,
    title: 'Ртуть + селен',
    text: (m) => `селен связывает Hg²⁺ в нерастворимый селенид ртути (HgSe): токсичность ртути снижена на ${pct(0.5 * hill(m.selenium || 0, 1, 1))} % (антагонизм)`,
  },
  {
    id: 'hf_ca', targets: ['neuron', 'cardiomyocyte', 'hepatocyte', 'erythrocyte', 'immune', 'bacteria', 'yeast'], kind: 'antidote', level: 'good',
    active: (m) => (m.hydrofluoric_acid || 0) > 200 && (m.calcium || 0) > 1500,
    title: 'Плавиковая кислота + кальций',
    text: (m, o, s) => `Ca²⁺ (${((m.calcium || 0) / 1000).toFixed(1)} мМ) осаждает фторид в CaF₂: свободный F⁻ снижен в ${
      (1 + 1.5 * ((m.calcium || 0) / 1000)).toFixed(1)} раза, ингибирование енолазы гликолиза — ${pct(fluorideTox(s || { medium: m }))} %`,
  },
  {
    id: 'str_dz', targets: ['neuron'], kind: 'antidote', level: 'good',
    active: (m, o) => o.str > 0.2 && o.dz > 0.15,
    title: 'Стрихнин + диазепам',
    text: (m, o) => `диазепам усиливает GABA_A-торможение (${pct(o.dz)} %) и компенсирует выпадение глицинового торможения от стрихнина (${pct(o.str)} %): судороги подавлены`,
  },
  {
    id: 'coc_bb', targets: ['cardiomyocyte', 'hemodynamics'], kind: 'synergy', level: 'danger',
    active: (m, o) => o.coc > 0.2 && o.bb > 0.25,
    title: 'Кокаин + пропранолол',
    text: (m, o, s, t) => (t === 'cardiomyocyte'
      ? `β-блокада (${pct(o.bb)} %) ослабляет тахикардию от кокаина (${pct(o.coc)} %), но не коронароспазм и аритмогенный риск`
      : `β-блокада (${pct(o.bb)} %) снимает тахикардию кокаина (${pct(o.coc)} %), но оставляет α₁-вазоконстрикцию неоппонированной — АД растёт (риск гипертонического криза)`),
  },
  {
    id: 'coc_eth', targets: ['neuron', 'cardiomyocyte', 'hemodynamics'], kind: 'synergy', level: 'danger',
    active: (m, o) => o.coc > 0.2 && hill(m.ethanol || 0, 5000, 1) > 0.25,
    title: 'Этанол + кокаин',
    text: (m, o, s, t) => `этанол ${((m.ethanol || 0) / 1000).toFixed(0)} мМ + кокаин (${pct(o.coc)} %): кокаэтилен и аддитивная кардиотоксичность${
      t === 'neuron' ? ' — возбуждение ЦНС и судорожный риск растут' : ' — аритмогенный риск и угнетение миокарда суммируются'}`,
  },
  {
    id: 'dsf_eth', targets: ['hepatocyte'], kind: 'risk', level: 'danger',
    active: (m, o) => o.dsf > 0.2 && (m.ethanol || 0) > 2000,
    title: 'Этанол + дисульфирам',
    text: (m, o, s) => `дисульфирам блокирует альдегиддегидрогеназу (${pct(o.dsf)} %): ацетальдегид ${Math.round(s.acetaldehyde || 0)} мкМ накапливается — реакция непереносимости этанола (тахикардия, гиперемия, тошнота)`,
  },
  {
    id: 'dsf_apap', targets: ['hepatocyte'], kind: 'correction', level: 'good',
    active: (m, o) => o.dsf > 0.2 && (m.paracetamol || 0) > 50,
    title: 'Дисульфирам + парацетамол',
    text: (m, o, s) => `дисульфирам ингибирует CYP2E1 (${pct(0.5 * o.dsf)} %): образование NAPQI из парацетамола снижено — гепатотоксичность меньше (глутатион ${pct(s.gsh ?? 1)} %)`,
  },
  {
    id: 'oxalate_ca', targets: GLYCOLYSIS_TARGETS, kind: 'antidote', level: 'good',
    active: (m) => (m.oxalic_acid || 0) > 500 && (m.calcium || 0) > 1500,
    title: 'Щавелевая кислота + кальций',
    text: (m, o, s) => `Ca²⁺ (${((m.calcium || 0) / 1000).toFixed(1)} мМ) осаждает оксалат в CaC₂O₄: свободный оксалат снижен в ${
      (1 + (m.calcium || 0) / 1000).toFixed(1)} раза, блокада гликолиза — ${pct(oxalateTox(s || { medium: m }))} %`,
  },
  {
    id: 'ammonia_hypo', targets: ['neuron', 'hepatocyte'], kind: 'synergy', level: 'danger',
    active: (m) => hill(m.ammonia || 0, 300, 1) * hill(m.hypochlorite || 0, 100, 1) > 0.15,
    title: 'Аммиак + гипохлорит',
    text: (m) => `хлораминобразование: NH₃ + HOCl → NH₂Cl/NHCl₂ — токсичные хлорамины усиливают окислительное повреждение (хлорамины ${pct(hill(m.ammonia || 0, 300, 1) * hill(m.hypochlorite || 0, 100, 1))} %)`,
  },
  {
    id: 'ag_cl', targets: METAL_TARGETS, kind: 'antagonism', level: 'good',
    active: (m) => (m.silver || 0) > 0.5 && (m.nacl || 0) > 10000,
    title: 'Серебро + хлорид натрия',
    text: (m) => `Cl⁻ осаждает Ag⁺ в нерастворимый AgCl: свободное серебро снижено в ${Math.round(1 + (m.nacl || 0) / 2000)} раз (антисептическое действие теряется)`,
  },
  {
    id: 'cr_vitc', targets: METAL_TARGETS, kind: 'antidote', level: 'good',
    active: (m) => (m.chromium || 0) > 1 && hill(m.vitamin_c || 0, 300, 1) > 0.2,
    title: 'Хромат + витамин C',
    text: (m) => `аскорбат восстанавливает Cr(VI) до Cr(III): свободный хромат снижен в ${(1 + 3 * hill(m.vitamin_c || 0, 300, 1)).toFixed(1)} раза (детоксикация)`,
  },
  {
    id: 'acid_bic', targets: ['neuron', 'cardiomyocyte', 'hepatocyte', 'erythrocyte', 'hemodynamics', 'bacteria', 'yeast'], kind: 'correction', level: 'good',
    active: (m) => (m.sulfuric_acid || 0) > 500 && (m.bicarbonate || 0) > 5000,
    title: 'Серная кислота + гидрокарбонат',
    text: (m, o, s) => `гидрокарбонат нейтрализует 2 H⁺ серной кислоты (H₂SO₄ + 2 NaHCO₃ → Na₂SO₄ + 2 CO₂ + 2 H₂O): pH среды ${(s.pH || 0).toFixed(2)}`,
  },
  {
    id: 'cn_h2s', targets: ['neuron', 'cardiomyocyte', 'hepatocyte', 'hemodynamics'], kind: 'synergy', level: 'danger',
    active: (m) => (m.cyanide || 0) > 1 && (m.hydrogen_sulfide || 0) > 2,
    title: 'Цианид + сероводород',
    text: (m) => `оба блокируют цитохром-c-оксидазу: суммарная блокада дыхательной цепи ${pct(cyanideBlock(m))} %`,
  },
];

/**
 * Активные взаимодействия в камере для указанной цели.
 * @param {object} state состояние камеры
 * @param {string} target id камеры (neuron, cardiomyocyte, hemodynamics, hepatocyte, …)
 * @returns {{id:string, kind:string, level:string, title:string, text:string}[]}
 */
export function drugInteractions(state, target) {
  const m = (state && state.medium) || {};
  const o = drugOccupancy(m);
  const out = [];
  for (const r of RULES) {
    if (!r.targets.includes(target)) continue;
    if (r.active(m, o, state, target)) {
      out.push({ id: r.id, kind: r.kind, level: r.level, title: r.title, text: r.text(m, o, state, target) });
    }
  }
  return out;
}

/** Строки для списка активных механизмов в инспекторе. */
export function interactionNotes(state, target) {
  return drugInteractions(state, target).map((it) => {
    const mark = it.kind === 'antidote' || it.kind === 'correction' ? '✓' : '⚠';
    return `${mark} Взаимодействие — ${it.title}: ${it.text}`;
  });
}
