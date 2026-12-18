// Topic groups for Quick launch, Endless and Pass & play. Every prompt id belongs to exactly one.
export const TOPICS = [
  { id: 'food', name: 'Food & drink', icon: '🍕', ids: 'fruit pasta cheese veg breakfast spice bread dessert soup sandwich pizza condiment coffee tea candy cookie nut mushroom japanfood mexfood indianfood potato cake cocktail fastfood grain winegrape beer cereal apple berry bean' },
  { id: 'nature', name: 'Animals & nature', icon: '🦊', ids: 'dog bird shark cat mammal seacreature tree flower insect reptile horse fish primate babyanimal groupname cloud mountain river island dinosaur rock weather' },
  { id: 'places', name: 'Places', icon: '🗺️', ids: 'africa capital statecap usstate europe asia americas uscity worldcity desert lake sea canprov natpark' },
  { id: 'sport', name: 'Sports & games', icon: '🏀', ids: 'ballsport olympic nfl nba mlb boardgame cardgame chess martial videogame console sportsgear yoga' },
  { id: 'screen', name: 'Screen & music', icon: '🎬', ids: 'disney superhero pokemon hp starwars mcu beatles simpsons mario musical genre dance sitcom cartoon pixar bond instrument' },
  { id: 'people', name: 'History & stories', icon: '🏛️', ids: 'painter scientist greekgod shakespeare president composer author philosopher explorer romanemp monarch ukpm norsegod egyptgod mythcreature fairytale nursery' },
  { id: 'science', name: 'Science & words', icon: '🔭', ids: 'space element bone code language constellation organ shape unit greek phobia ology moon nato zodiac tarot colour gem font currency' },
  { id: 'stuff', name: 'Everyday stuff', icon: '🧰', ids: 'car app job furniture kitchen tool clothing hat shoe fabric vehicle room techco fashion airline knot' },
].map((t) => ({ ...t, ids: new Set(t.ids.split(' ')) }));
export const topicOf = (id) => TOPICS.find((t) => t.ids.has(id));
