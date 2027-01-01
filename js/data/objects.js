/** Каталог объектов исследования: клетки человека и других организмов, абиотические среды. */
import { neuron } from '../sim/models/neuron.js';
import { cardiomyocyte } from '../sim/models/cardiomyocyte.js';
import { hepatocyte } from '../sim/models/hepatocyte.js';
import { erythrocyte } from '../sim/models/erythrocyte.js';
import { bacteria } from '../sim/models/bacteria.js';
import { yeast } from '../sim/models/yeast.js';
import { plant } from '../sim/models/plant.js';
import { water } from '../sim/models/water.js';
import { soil } from '../sim/models/soil.js';
import { hemodynamics } from '../sim/models/hemodynamics.js';
import { immune } from '../sim/models/immune.js';

export const ZONES = [
  { id: 'human', title: 'Организм человека', hint: 'клетки in vitro' },
  { id: 'micro', title: 'Микробы · грибы · растения', hint: 'другие организмы' },
  { id: 'abiotic', title: 'Абиотическая среда', hint: 'неживая природа' },
  { id: 'systems', title: 'Системы организма', hint: 'кровоток, давление, иммунитет' },
];

/**
 * Порядок объектов совпадает с раскладкой сцены и клавишами 1–9.
 * accent — цвет иконки и подсветки в интерфейсе.
 */
export const OBJECTS = [
  {
    id: 'neuron', model: neuron, zone: 'human', accent: '#ffb454',
    name: 'Нейрон', tag: 'нервная ткань',
    description: 'Возбудимая клетка мозга. Реагирует на ацетилхолин и кофеин, блокируется тетродотоксином, остро нуждается в кислороде и глюкозе.',
  },
  {
    id: 'cardiomyocyte', model: cardiomyocyte, zone: 'human', accent: '#ff7a66',
    name: 'Кардиомиоцит', tag: 'миокард',
    description: 'Клетка сердечной мышцы. Адреналин ускоряет и усиливает сокращения, ацетилхолин тормозит, атропин снимает торможение, тетродотоксин останавливает сердце.',
  },
  {
    id: 'hepatocyte', model: hepatocyte, zone: 'human', accent: '#f7c59f',
    name: 'Гепатоцит', tag: 'печень',
    description: 'Главная биохимическая лаборатория организма: обезвреживает этанол и H₂O₂, запасает гликоген под действием инсулина и расщепляет его под действием адреналина.',
  },
  {
    id: 'erythrocyte', model: erythrocyte, zone: 'human', accent: '#ff5d6c',
    name: 'Эритроцит', tag: 'кровь',
    description: 'Безъядерная клетка-переносчик кислорода. Чувствителен к CO, нитриту и осмосу; не имеет митохондрий, поэтому устойчив к цианиду; каталаза защищает от H₂O₂.',
  },
  {
    id: 'bacteria', model: bacteria, zone: 'micro', accent: '#5ad1c8',
    name: 'Кишечная палочка', tag: 'бактерия',
    description: 'Прокариот с пептидогликановой стенкой. Растёт на глюкозе; ампициллин убивает только делящиеся клетки, цианид останавливает дыхание, но оставляет брожение.',
  },
  {
    id: 'yeast', model: yeast, zone: 'micro', accent: '#b6e36b',
    name: 'Дрожжи', tag: 'грибы',
    description: 'Одноклеточный гриб. Сбраживает глюкозу в этанол, который сам же накапливает и при высоких концентрациях становится токсичным. Устойчив к цианиду и ампициллину.',
  },
  {
    id: 'plant', model: plant, zone: 'micro', accent: '#4ade80',
    name: 'Клетка листа', tag: 'растение',
    description: 'Фотосинтезирующая клетка. Атразин блокирует фотосистему II, нитрат служит азотным питанием, соль и кислота угнетают фотосинтез, кадмий разрушает хлорофилл.',
  },
  {
    id: 'water', model: water, zone: 'abiotic', accent: '#58c4dd',
    name: 'Пресный водоём', tag: 'вода · абиотика',
    description: 'Водная среда: карбонатный буфер (pH), растворённый кислород, гидролиз и фотолиз загрязнителей, сорбция Cd²⁺, окисление нитрита. Оценивается качество воды.',
  },
  {
    id: 'soil', model: soil, zone: 'abiotic', accent: '#c9a27e',
    name: 'Почва', tag: 'почва · абиотика',
    description: 'Почвенный раствор и гумус: буферная ёмкость по кислоте, сорбция Cd²⁺ (Kd зависит от pH), вымывание нитрата и подвижного металла, быстрая деградация H₂O₂.',
  },
  {
    id: 'hemodynamics', model: hemodynamics, zone: 'systems', accent: '#ff8fa3',
    name: 'Кровоток и давление', tag: 'гемодинамика',
    description: 'Системная гемодинамика: тонус артериол (α₁, β₂, M3→NO, H1), ОПСС, ЧСС, ударный объём, ОЦК, проницаемость капилляров и барорефлекс. Давление = минутный объём × ОПСС. ЛПС через iNOS вызывает септическую вазодилатацию.',
  },
  {
    id: 'immune', model: immune, zone: 'systems', accent: '#c4b5fd',
    name: 'Иммунная клетка', tag: 'макрофаг',
    description: 'Макрофаг врождённого иммунитета: распознаёт ЛПС через TLR4 → NF-κB → цитокины (TNF-α, IL-6, IL-1β) и респираторный взрыв, фагоцитирует ЛПС. Кортизол и этанол подавляют активацию, высокий кортизол запускает апоптоз.',
  },
];

const BY_ID = new Map(OBJECTS.map((o) => [o.id, o]));

export function getObjectDef(id) {
  return BY_ID.get(id) || null;
}
