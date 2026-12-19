// Appeals: at the end of a game, answers that weren't on our list get a second look on Wikipedia.
// If Wikipedia has an article with that exact name and it says it's the right kind of thing,
// the answer wins a bonus. Closed lists (every capital, every element...) have no appeals:
// they are complete, so an answer that's missing from them is simply wrong.
// q: extra search words, re: what the article's description or first lines must say.
// An upheld appeal scores the tier the answer would have had on the list. How well known it is comes
// from its Wikipedia article's daily views, compared with the answers already on that prompt's list
// (appealcal.js, measured Dec 19 2026), so a common answer someone forgot to list
// scores low and a real deep cut scores high. If the views can't be read it counts as Cloud Nine.
import { RATIOS, SCALE, DEFAULT_SCALE } from './appealcal.js';
export function appealTier(P, views) {
  if (!(views > 0)) return 3;
  const sc = SCALE[P.id] || DEFAULT_SCALE, lv = Math.log(views);
  for (let t = 0; t < 5; t++) if (lv >= Math.log(sc) + (Math.log(RATIOS[t]) + Math.log(RATIOS[t + 1])) / 2) return t + 1;
  return 6;
}
const R = (s) => new RegExp(s, 'i');
export const WK = {
  fruit: { q: 'fruit', re: R('\\bfruits?\\b|\\bberr(y|ies)\\b|citrus|cultivar|melon') },
  dog: { q: 'dog breed', re: R('\\bdog breeds?\\b|breed of (domestic )?dogs?|\\bhound\\b|\\bterrier\\b|\\bspaniel\\b|\\bretriever\\b|crossbreed') },
  instrument: { q: 'musical instrument', re: R('musical instrument|\\binstrument\\b|\\bdrum\\b|\\bflute\\b|\\blute\\b|\\bzither\\b|\\bhorn\\b|percussion|aerophone|chordophone|idiophone|membranophone') },
  bird: { q: 'bird', re: R('\\bbirds?\\b|species of (\\w+ )?(duck|owl|hawk|gull|finch|warbler|parrot|pigeon)|\\bpasserine\\b') },
  veg: { q: 'vegetable', re: R('vegetable|\\bleaf\\b|\\broot\\b|\\btuber\\b|\\blegume\\b|\\bbean\\b|\\bcultivar\\b|edible plant|\\bgreens\\b') },
  ballsport: { q: 'ball sport', re: R('\\bball\\b') },
  cheese: { q: 'cheese', re: R('\\bcheeses?\\b') },
  shark: { q: 'shark', re: R('\\bsharks?\\b') },
  boardgame: { q: 'board game', re: R('board game|tabletop game|strategy game played on') },
  gem: { q: 'gemstone', re: R('gemstone|\\bgem\\b|\\bmineral\\b|semi-precious|precious stone') },
  colour: { q: 'colour', re: R('\\bcolou?rs?\\b|\\bshade\\b|\\bhue\\b|\\btint\\b|\\bpigment\\b') },
  painter: { q: 'painter', re: R('\\bpainter\\b|\\bartist\\b') },
  code: { q: 'programming language', re: R('programming language|scripting language|query language') },
  breakfast: { q: 'breakfast food', re: R('breakfast') },
  car: { q: 'car manufacturer', re: R('automobile|\\bcar\\b|\\bcars\\b|automaker|automotive|vehicle manufacturer|motor company') },
  scientist: { q: 'scientist', re: R('scientist|physicist|chemist|biologist|astronomer|mathematician|geologist|naturalist|inventor|engineer|physician|psychologist|botanist|zoologist|geneticist|ecologist|researcher') },
  cat: { q: 'cat breed', re: R('cat breed|breed of (domestic )?cats?') },
  tree: { q: 'tree', re: R('\\btrees?\\b') },
  spice: { q: 'spice herb', re: R('\\bspice\\b|\\bherb\\b|seasoning|condiment|culinary') },
  language: { q: 'language', re: R('\\blanguages?\\b|\\bdialect\\b|\\bcreole\\b|\\bpidgin\\b') },
  mammal: { q: 'mammal', re: R('\\bmammals?\\b|\\bmarsupial\\b|\\brodent\\b|\\bprimate\\b|\\bungulate\\b|species of (bat|deer|antelope|monkey|rat|mouse|squirrel|whale|dolphin)') },
  seacreature: { q: 'marine animal', re: R('marine|\\bsea\\b|ocean|mollus[ck]|crustacean|cnidarian|echinoderm|invertebrate') },
  superhero: { q: 'superhero', re: R('superhero|super hero|vigilante|comic book character|comics character') },
  currency: { q: 'currency', re: R('\\bcurrency\\b|\\bcoin\\b|monetary unit|money') },
  flower: { q: 'flower', re: R('flower|flowering plant|\\bgenus\\b of (flowering )?plants|ornamental plant|\\bperennial\\b|\\bshrub\\b') },
  pokemon: { q: 'Pokémon', re: R('pok[eé]mon') },
  olympic: { q: 'Olympic sport', re: R('olympic') },
  bread: { q: 'bread', re: R('\\bbreads?\\b|\\bflatbread\\b|\\bbun\\b|\\broll\\b|\\bloaf\\b') },
  dessert: { q: 'dessert', re: R('dessert|\\bcake\\b|pastry|pudding|confection|\\bsweet\\b') },
  soup: { q: 'soup', re: R('\\bsoups?\\b|\\bbroth\\b|\\bstew\\b|chowder|bisque') },
  sandwich: { q: 'sandwich', re: R('sandwich') },
  pizza: { q: 'pizza topping', re: R('food|\\bmeat\\b|cheese|vegetable|sausage|sauce|\\bham\\b|herb|fruit|fish|seafood|salami') },
  condiment: { q: 'sauce', re: R('\\bsauces?\\b|condiment|\\bdip\\b|relish|dressing|\\bpaste\\b|chutney|pickle') },
  coffee: { q: 'coffee drink', re: R('coffee|espresso') },
  tea: { q: 'tea', re: R('\\btea\\b|infusion|tisane') },
  candy: { q: 'candy', re: R('candy|confection|chocolate bar|\\bsweets?\\b|chocolate') },
  cookie: { q: 'cookie', re: R('cookie|biscuit') },
  nut: { q: 'nut', re: R('\\bnuts?\\b|\\bseeds?\\b|kernel') },
  mushroom: { q: 'mushroom', re: R('mushroom|fung(us|i)|\\bbolete\\b|toadstool') },
  japanfood: { q: 'Japanese dish', re: R('japan') },
  mexfood: { q: 'Mexican dish', re: R('mexic') },
  indianfood: { q: 'Indian dish', re: R('india|punjab|bengal|kerala|tamil|gujarat|hyderabad|kashmir|goa|rajasthan|south asian') },
  potato: { q: 'potato dish', re: R('potato') },
  cake: { q: 'cake', re: R('\\bcakes?\\b|\\btorte\\b|gateau|sponge') },
  insect: { q: 'insect', re: R('insect|beetle|\\bmoth\\b|butterfly|\\bfly\\b|\\bwasp\\b|\\bbee\\b|\\bant\\b|cricket|grasshopper|\\bbug\\b') },
  reptile: { q: 'reptile', re: R('reptile|\\blizard|\\bsnake|\\bturtle|tortoise|\\bgecko|\\bskink|\\biguana|crocodil|\\bviper|\\bpython|\\bboa\\b|chameleon|squamate') },
  horse: { q: 'horse breed', re: R('horse breed|breed of (horse|pony)|pony breed|\\bpony\\b|\\bhorses?\\b') },
  fish: { q: 'fish', re: R('\\bfish(es)?\\b|species of|ray-finned|actinopterygii|\\bshark\\b|\\beel\\b|catfish|\\bcichlid') },
  primate: { q: 'monkey', re: R('monkey|\\bape\\b|primate|lemur|gibbon|macaque|tamarin|marmoset|langur|\\bloris\\b|tarsier') },
  cloud: { q: 'weather', re: R('weather|meteorolog|\\bcloud|\\bwind\\b|\\bwinds\\b|\\bstorm|precipitation|atmospheric|optical phenomenon|\\bfog\\b|\\bice\\b|\\bsnow') },
  mountain: { q: 'mountain', re: R('mountain|\\bpeak\\b|volcano|\\bmount\\b|summit|stratovolcano|massif|\\bhill\\b') },
  river: { q: 'river', re: R('\\brivers?\\b|tributary') },
  island: { q: 'island', re: R('\\bislands?\\b|\\batoll\\b|\\bisle\\b|archipelago') },
  composer: { q: 'composer', re: R('composer') },
  author: { q: 'novelist', re: R('novelist|\\bwriter\\b|\\bauthor\\b') },
  philosopher: { q: 'philosopher', re: R('philosoph') },
  explorer: { q: 'explorer', re: R('explorer|navigator|voyager|traveller|traveler|mountaineer|astronaut|cosmonaut|adventurer|conquistador') },
  mythcreature: { q: 'mythical creature', re: R('myth|legend|folklore|cryptid|creature|spirit|monster|demon') },
  musical: { q: 'musical', re: R('\\bmusical\\b') },
  genre: { q: 'music genre', re: R('genre|style of (popular |folk )?music|music style|musical style|subgenre') },
  dance: { q: 'dance', re: R('\\bdances?\\b|dancing') },
  martial: { q: 'martial art', re: R('martial art|combat sport|fighting style|wrestling|self-defen[cs]e|boxing') },
  cardgame: { q: 'card game', re: R('card game|trick-taking|collectible card|patience game|solitaire') },
  chess: { q: 'chess opening', re: R('\\bchess\\b') },
  font: { q: 'typeface', re: R('typeface|\\bfont\\b|type family|sans-serif|serif') },
  hp: { q: 'Harry Potter', re: R('harry potter') },
  starwars: { q: 'Star Wars', re: R('star wars') },
  dinosaur: { q: 'dinosaur', re: R('dinosaur|theropod|sauropod|ornithopod|ceratopsian|hadrosaur|ankylosaur|stegosaur|pachycephalosaur') },
  simpsons: { q: 'The Simpsons', re: R('simpsons') },
  mario: { q: 'Mario', re: R('mario|nintendo') },
  console: { q: 'video game console', re: R('video game console|game console|handheld|home console') },
  app: { q: 'social media', re: R('social media|social network|messaging app|instant messaging|microblogging|video-sharing|photo-sharing') },
  fastfood: { q: 'fast food restaurant', re: R('fast food|fast-food|quick service|restaurant chain|fast casual') },
  cocktail: { q: 'cocktail', re: R('cocktail|mixed drink') },
  job: { q: 'occupation', re: R('occupation|profession|\\bjob\\b|\\btrade\\b|worker|person who|someone who|one who|employment|tradesperson|craftsman|vocation') },
  furniture: { q: 'furniture', re: R('furniture|\\bchair\\b|\\btable\\b|\\bdesk\\b|\\bcabinet\\b|\\bsofa\\b|\\bstool\\b|\\bbench\\b|\\bbed\\b|\\bcouch\\b|\\bchest\\b') },
  kitchen: { q: 'kitchen utensil', re: R('kitchen|utensil|cookware|cooking|\\bcook\\b|culinary|food preparation|bakeware|\\bappliance\\b') },
  tool: { q: 'tool', re: R('\\btools?\\b|hand tool|power tool|instrument used|device used|implement') },
  clothing: { q: 'garment', re: R('garment|clothing|\\bclothes\\b|\\bworn\\b|apparel|\\bdress\\b|\\bshirt\\b|\\bcoat\\b|\\bjacket\\b|\\btrousers\\b|headwear|footwear|underwear|\\brobe\\b') },
  hat: { q: 'hat', re: R('\\bhats?\\b|\\bcap\\b|headwear|headgear|headdress|bonnet') },
  shoe: { q: 'shoe', re: R('\\bshoes?\\b|footwear|\\bboots?\\b|sandal|slipper') },
  fabric: { q: 'fabric', re: R('fabric|textile|\\bcloth\\b|\\bweave\\b|woven|\\bfibre\\b|\\bfiber\\b|\\byarn\\b') },
  vehicle: { q: 'vehicle', re: R('vehicle|\\bcar\\b|\\bboat\\b|\\bship\\b|aircraft|\\bcarriage\\b|\\bcart\\b|bicycle|tricycle|motorcycle|\\btruck\\b|\\bwagon\\b|\\bsled\\b|\\bsledge\\b|\\bvessel\\b|\\btrain\\b|locomotive') },
  organ: { q: 'anatomy', re: R('anatomy|anatomical|human body|\\borgans?\\b|\\bgland\\b|\\bmuscle\\b|\\bbone\\b|\\bnerve\\b|\\bartery\\b|\\bvein\\b|tissue|\\bpart of the\\b') },
  shape: { q: 'shape geometry', re: R('\\bshape\\b|geometry|geometric|polygon|polyhedron|\\bcurve\\b|\\bsolid\\b|\\bfigure\\b|polytope|\\bsurface\\b') },
  unit: { q: 'unit of measurement', re: R('\\bunit\\b|units of|measurement|measure of') },
  phobia: { q: 'phobia', re: R('phobia|\\bfear\\b|aversion') },
  room: { q: 'room', re: R('\\broom\\b|\\bchamber\\b|\\bspace\\b in a|\\bhall\\b|parlour|parlor') },
  sportsgear: { q: 'sports equipment', re: R('sports equipment|equipment|\\bball\\b|\\bbat\\b|\\bracket\\b|\\bracquet\\b|\\bstick\\b|\\bclub\\b|protective gear|\\bused in\\b|\\bused to\\b') },
  uscity: { q: 'city United States', re: R('\\b(city|town|village|borough|municipality|community|census-designated)\\b.*\\b(united states|u\\.s\\.|alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming)') },
  worldcity: { q: 'city', re: R('\\b(city|capital|town|municipality|metropolis|port)\\b') },
  desert: { q: 'desert', re: R('\\bdeserts?\\b') },
  lake: { q: 'lake', re: R('\\blakes?\\b|\\bloch\\b|\\blough\\b|reservoir') },
  sea: { q: 'sea', re: R('\\b(marginal )?sea\\b') },
  sitcom: { q: 'sitcom', re: R('sitcom|situation comedy|comedy series|comedy television') },
  videogame: { q: 'video game', re: R('video game|computer game|arcade game|mobile game|game developed') },
  cartoon: { q: 'animated series', re: R('animated (television )?series|cartoon|animated sitcom|anime') },
  techco: { q: 'technology company', re: R('technology company|tech company|software|semiconductor|electronics|computer|internet company|startup|multinational') },
  fashion: { q: 'fashion brand', re: R('fashion|clothing|apparel|luxury|couture|designer|sportswear|footwear|label|retailer') },
  airline: { q: 'airline', re: R('\\bairlines?\\b|\\bcarrier\\b|flag carrier') },
  apple: { q: 'apple cultivar', re: R('apple|\\bcultivar\\b|\\bmalus\\b') },
  berry: { q: 'berry', re: R('\\bberr(y|ies)\\b|\\bfruit\\b|\\bshrub\\b|\\brubus\\b|\\bvaccinium\\b|\\bribes\\b') },
  bean: { q: 'bean', re: R('\\bbeans?\\b|\\blegumes?\\b|\\bpulse\\b|\\bphaseolus\\b|\\bvigna\\b|fabaceae') },
  grain: { q: 'cereal grain', re: R('\\bgrains?\\b|\\bcereal\\b|pseudocereal|\\bmillet\\b|\\bgrass\\b') },
  winegrape: { q: 'grape variety', re: R('grape variety|wine grape|\\bgrape\\b|\\bvitis\\b|cultivar') },
  beer: { q: 'beer style', re: R('\\bbeer\\b|\\bale\\b|\\blager\\b|\\bstout\\b|brew') },
  cereal: { q: 'breakfast cereal', re: R('breakfast cereal|\\bcereal\\b') },
  rock: { q: 'rock mineral', re: R('\\brocks?\\b|\\bminerals?\\b|igneous|sedimentary|metamorphic|gemstone|\\bore\\b') },
  moon: { q: 'moon', re: R('natural satellite|\\bmoon\\b|satellite of|moonlet') },
  knot: { q: 'knot', re: R('\\bknots?\\b|\\bhitch\\b|\\bbend\\b|\\bloop\\b|\\blashing\\b|necktie') },
  yoga: { q: 'yoga asana', re: R('\\basanas?\\b|yoga') },
  fairytale: { q: 'fairy tale', re: R('fairy tale|fairytale|folk tale|folktale|fable|legend|folklore|literary tale') },
  nursery: { q: 'nursery rhyme', re: R('nursery rhyme|children\\W?s song|folk song|rhyme') },
  weather: { q: 'weather', re: R('weather|meteorolog|\\bwind\\b|precipitation|\\bstorm\\b|atmospheric|\\bfog\\b|\\bcloud\\b') },
  ology: { q: 'study', re: R('\b\w+ology\b') },
};
const SKIP = /disambiguation|topic referred to by the same term|wikimedia list article/i;
const nrm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s*\(.*?\)\s*/g, ' ').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const API = 'https://en.wikipedia.org/w/api.php?format=json&origin=*&redirects=1&prop=description|extracts|pageviews&pvipdays=60&exintro=1&explaintext=1&exsentences=3&action=query';

// -> {ok:true, title, url} | {ok:false, why} ; throws only on network failure
export async function appeal(P, typed, fetchFn = fetch) {
  const W = WK[P.id];
  if (!W) return { ok: false, why: 'This list is complete, so nothing outside it counts.' };
  const want = nrm(typed);
  if (want.length < 3) return { ok: false, why: 'Too short to check.' };
  const cap = typed.trim().replace(/\s+/g, ' ');
  const titles = [cap, cap + ' (' + W.q.split(' ').pop() + ')', cap + ' ' + W.q.split(' ').pop()].join('|');
  const pages = [], from = {};
  const grab = async (url) => {
    const r = await fetchFn(url); if (!r.ok) throw new Error('http ' + r.status);
    const j = await r.json();
    for (const rd of (j.query && j.query.redirects) || []) (from[rd.to] = from[rd.to] || []).push(rd.from);
    for (const p of Object.values((j.query && j.query.pages) || {})) if (!('missing' in p) && p.title) pages.push(p);
  };
  await grab(API + '&titles=' + encodeURIComponent(titles));
  if (!pages.some((p) => match(p))) await grab(API + '&generator=search&gsrlimit=4&gsrsearch=' + encodeURIComponent(cap + ' ' + W.q));
  const hit = pages.find((p) => match(p));
  if (hit) {
    const pv = Object.values(hit.pageviews || {}).filter((x) => x != null).sort((a, b) => a - b), views = pv.length ? pv[pv.length >> 1] : 0; // median day: a news spike doesn't count
    return { ok: true, title: hit.title, url: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(hit.title.replace(/ /g, '_')), views, tier: appealTier(P, views) };
  }
  const named = pages.find((p) => nameOk(p));
  return { ok: false, why: named ? `Wikipedia has “${named.title}”, but it isn’t described as one.` : 'No Wikipedia article by that name.' };
  function nameOk(p) {
    const sfx = ' ' + nrm(W.q.split(' ').pop());
    return [p.title, ...(from[p.title] || [])].some((x) => { const t = nrm(x); return t === want || t.replace(/ /g, '') === want.replace(/ /g, '') || t === want + sfx; });
  }
  function match(p) {
    const text = (p.description || '') + ' ' + (p.extract || '').slice(0, 600);
    if (SKIP.test(p.description || '') || SKIP.test(p.title)) return false;
    return nameOk(p) && W.re.test(text);
  }
}
