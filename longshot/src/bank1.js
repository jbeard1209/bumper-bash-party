// Long Shot question bank, part 1. Everything here is written for this game.
// Each prompt:
//   id     stable id (used by saved stats and the daily seed)
//   q      the prompt shown to the player
//   strip  words that may be dropped from the end of an answer ("beagle dog" -> "beagle")
//   kind   true when "a kind of X" counts as X (bald eagle -> eagle) for answers we don't list
//   t      six tiers separated by "|": Liftoff | Trick Shot | Cloud Nine | Stratosphere | Orbit | Moonshot
//          answers separated by ","; alternate spellings by "/", the first one is shown
//   w      known wrong answers, one line each: "Reason = answer, answer/alt". {name} = the answer.
export default [
{ id: 'fruit', q: 'Name a fruit', strip: '', kind: true,
t: `Apple, Banana, Orange, Strawberry, Grape, Watermelon, Mango, Pineapple, Peach, Cherry, Pear, Blueberry, Lemon
| Tomato, Avocado, Cucumber, Pumpkin, Durian, Olive, Dragon fruit/dragonfruit/pitaya/pitahaya, Eggplant/aubergine, Jackfruit, Bell pepper/pepper/capsicum
| Kiwi/kiwifruit/kiwi fruit, Raspberry, Blackberry, Plum, Apricot, Lime, Grapefruit, Coconut, Papaya, Pomegranate, Nectarine, Cantaloupe, Honeydew/honeydew melon, Melon, Fig, Date, Cranberry, Clementine, Tangerine, Mandarin, Passion fruit/passionfruit, Lychee/litchi/lichee, Guava, Persimmon, Star fruit/starfruit/carambola, Plantain, Blackcurrant/black currant, Gooseberry, Kumquat, Boysenberry, Mulberry, Satsuma, Blood orange, Key lime, Zucchini/courgette, Squash
| Quince, Loquat, Rambutan, Mangosteen, Soursop/guanabana, Cherimoya/custard apple, Elderberry, Huckleberry, Lingonberry, Cloudberry, Feijoa/pineapple guava, Tamarind, Jabuticaba, Pawpaw/asimina, Medlar, Damson, Greengage, Yuzu, Bergamot, Pomelo, Ugli fruit/ugli, Salak/snake fruit, Longan, Physalis/cape gooseberry/goldenberry, Tayberry, Loganberry, Marionberry, Breadfruit, Acai/acai berry, Goji berry/goji/wolfberry, Kiwano/horned melon, Sapodilla, Barberry, Sloe, Redcurrant/red currant, Buddha's hand, Finger lime, Calamansi/calamondin, Prickly pear/cactus pear, Jujube, Chokeberry/aronia, Serviceberry/saskatoon/juneberry
| Cupuacu, Lucuma, Mamey sapote/mamey, Black sapote, Santol, Langsat/lanzones, Pulasan, Bilimbi, Marang, Ackee, Miracle fruit/miracle berry, Pitanga/surinam cherry, Salmonberry, Thimbleberry, Akebia, Hala fruit/hala, Noni, Wax apple/rose apple, Charichuelo, Sugar apple/sweetsop, Atemoya, Illawarra plum, Davidson's plum, Quandong, Bael, Wood apple, Jambolan/java plum, Natal plum/carissa, Bignay, Abiu, Canistel/eggfruit, Ilama, Biriba/rollinia, Monkey orange, Mangaba, Camu camu
| Monstera deliciosa/monstera, Ice cream bean/inga, Gac/gac fruit, Pequi, Kepel`,
w: `A vegetable, not a fruit = carrot, potato, lettuce, broccoli, onion, celery, spinach, cabbage, cauliflower, kale, radish, beetroot/beet, garlic, leek, asparagus, turnip
Rhubarb is a leaf stalk: cooked like fruit, but botanically a vegetable = rhubarb
A legume, not a fruit = peanut
A dried fruit: name the fresh one = raisin, sultana, prune
A nut, not a fruit = walnut, cashew, hazelnut, pecan, macadamia, pistachio
Not a real fruit = fruit loops, jelly bean, grapple`,
},
{ id: 'africa', q: 'Name a country in Africa', strip: '', kind: false,
t: `Egypt, Nigeria, South Africa, Kenya, Morocco, Ethiopia
| Madagascar, Chad, Togo, Mali
| Ghana, Algeria, Tanzania, Uganda, Somalia, Libya, Tunisia, Zimbabwe, Rwanda, Senegal, Cameroon, Angola, Zambia, Namibia, Botswana, Republic of the Congo/congo/congo brazzaville/congo republic, Democratic Republic of the Congo/drc/dr congo/congo kinshasa/democratic republic of congo, Ivory Coast/cote d'ivoire, Mozambique, Niger, Sudan, South Sudan, Liberia, Sierra Leone
| Burkina Faso, Benin, Gabon, Malawi, Eritrea, Djibouti, Mauritania, Guinea, Lesotho, Eswatini/swaziland, Central African Republic/car, Burundi, Gambia/the gambia, Mauritius, Seychelles, Cape Verde/cabo verde
| Guinea-Bissau/guinea bissau, Equatorial Guinea, Comoros
| Sao Tome and Principe/sao tome/sao tome & principe`,
w: `A city, not a country = cairo, lagos, nairobi, timbuktu, marrakech/marrakesh, casablanca, johannesburg, cape town, addis ababa, accra, dakar, kinshasa, tripoli, algiers, tunis, khartoum, mogadishu, zanzibar city
In Asia, not Africa = saudi arabia, yemen, oman, india, iraq, iran, jordan, israel, syria, lebanon, uae/united arab emirates, qatar, kuwait, pakistan
A region, not a country = sahara, sahel, horn of africa, west africa, east africa, north africa, congo basin, serengeti, kalahari, darfur
Disputed territory, not recognised by most countries = western sahara, somaliland
Part of another country, not a country itself = zanzibar, reunion, canary islands/canaries, mayotte, saint helena/st helena, madeira, ceuta, melilla
An old name, the country has since been renamed = rhodesia, abyssinia, zaire, dahomey, upper volta, gold coast, tanganyika, bechuanaland, basutoland
That's the continent = africa
Not a country = wakanda, zamunda, timbuktu`,
},
{ id: 'dog', q: 'Name a dog breed', strip: 'dog', kind: true,
t: `Labrador retriever/labrador/lab, Golden retriever/golden, German shepherd/alsatian, Poodle, Bulldog/english bulldog, Beagle, Chihuahua, Husky/siberian husky, Pug
| Dachshund/sausage dog/wiener dog, Corgi/welsh corgi/pembroke welsh corgi, Great Dane, Dalmatian, Shih tzu, Pomeranian
| Rottweiler, Boxer, Doberman/dobermann/doberman pinscher, Border collie, Collie/rough collie, Yorkshire terrier/yorkie, French bulldog/frenchie, Cocker spaniel, Springer spaniel/english springer spaniel, Maltese, Bichon frise/bichon, Saint Bernard/st bernard, Bernese mountain dog/bernese, Newfoundland/newfie, Greyhound, Whippet, Jack Russell terrier/jack russell, Boston terrier, Pit bull/pitbull/american pit bull terrier, Staffordshire bull terrier/staffy/staffie, Bull terrier, Schnauzer/miniature schnauzer, Australian shepherd/aussie, Shiba inu/shiba, Akita, Samoyed, Malamute/alaskan malamute, Chow chow/chow, Shar pei, Cavalier King Charles spaniel/cavalier/king charles spaniel, Basset hound/basset, Bloodhound, Labradoodle, Goldendoodle, Cockapoo, Westie/west highland white terrier/west highland terrier, Scottish terrier/scottie, Mastiff, Pointer, Weimaraner, Vizsla, Irish setter/red setter, Sheepdog/old english sheepdog, Shetland sheepdog/sheltie, Papillon, Blue heeler/australian cattle dog/heeler, Belgian Malinois/malinois, Cane corso, Havanese, Lhasa apso
| Afghan hound/afghan, Borzoi, Irish wolfhound, Basenji, Bullmastiff, Airedale terrier/airedale, Cairn terrier/cairn, Border terrier, Bedlington terrier, Fox terrier, Rhodesian ridgeback, Saluki, Pekingese, Lowchen, Kerry blue terrier, Keeshond, Leonberger, Great Pyrenees/pyrenean mountain dog, Anatolian shepherd, Komondor, Puli, Briard, Bouvier des Flandres/bouvier, Bearded collie/beardie, Brittany/brittany spaniel, Chesapeake Bay retriever/chessie, Flat-coated retriever, Nova Scotia duck tolling retriever/toller, Portuguese water dog, Spanish water dog, Italian greyhound, Chinese crested, Xoloitzcuintli/xolo/mexican hairless, Pharaoh hound, Ibizan hound, Coonhound, Redbone coonhound, Treeing walker coonhound, Plott hound, Catahoula leopard dog/catahoula, American Eskimo dog/eskie, Schipperke, Brussels griffon/griffon, Affenpinscher, Tibetan mastiff, Tibetan terrier, Tibetan spaniel, Japanese chin, Dogue de Bordeaux/french mastiff, Neapolitan mastiff, Boerboel, Dogo Argentino, Presa canario, Kelpie/australian kelpie, Field spaniel, Clumber spaniel, Sussex spaniel, Welsh springer spaniel, Gordon setter, English setter, German shorthaired pointer, Wirehaired pointing griffon, Bracco Italiano, Spinone/spinone italiano, Lagotto Romagnolo/lagotto, Shikoku, Kishu, Jindo, Finnish spitz, Norwegian elkhound/elkhound, Swedish vallhund, Icelandic sheepdog, Bolognese, Coton de Tulear, Biewer terrier, Cardigan Welsh corgi, Dandie Dinmont terrier, Skye terrier, Sealyham terrier, Manchester terrier, Rat terrier, Parson Russell terrier, Norfolk terrier, Norwich terrier, Lakeland terrier, Glen of Imaal terrier, Soft-coated wheaten terrier/wheaten, Black Russian terrier
| Otterhound, Azawakh, Sloughi, Mudi, Pumi, Kooikerhondje/kooiker, Stabyhoun, Drentse patrijshond, Lancashire heeler, Cesky terrier, Kai ken, Thai ridgeback, Carolina dog, Peruvian Inca orchid/peruvian hairless, Chinook, Hovawart, Beauceron, Berger picard, Entlebucher mountain dog/entlebucher, Appenzeller sennenhund/appenzeller, Greater Swiss mountain dog, Bergamasco, Cirneco dell'Etna/cirneco, Segugio Italiano, Grand basset griffon vendeen, Petit basset griffon vendeen/pbgv, Porcelaine, Billy, Bleu de Gascogne, Karelian bear dog, Russian toy, Kangal, Sarplaninac, Tornjak, Lapponian herder, Finnish lapphund, Polish lowland sheepdog/pon, Slovensky cuvac, Hokkaido, Telomian, Danish-Swedish farmdog
| Norwegian lundehund/lundehund, Mountain cur, Chippiparai, Kintamani, Bucovina shepherd`,
w: `A mix, not a breed = mutt, mongrel, crossbreed, heinz 57
A wild relative, not a dog breed = wolf, coyote, fox, jackal, dingo, hyena, african wild dog
A cartoon dog, not a breed = snoopy, scooby doo, pluto, goofy, odie, clifford, bluey
A job dogs do, not a breed = police dog, guide dog, sniffer dog, sled dog, lapdog, gun dog, sheep dog
That's a cat = siamese, persian, maine coon, sphynx, bengal
Not a dog breed = hot dog, corn dog, dogfish, prairie dog, sea dog`,
},
{ id: 'space', q: 'Name a planet, moon or dwarf planet in our solar system', strip: '', kind: false,
t: `Earth, Mars, Jupiter, Saturn, Venus, Mercury, The Moon/moon/luna, Neptune, Uranus
| Pluto
| Titan, Europa, Io, Ganymede, Callisto, Phobos, Deimos, Enceladus, Triton, Ceres, Eris
| Charon, Makemake, Haumea, Mimas, Iapetus, Rhea, Dione, Tethys, Hyperion, Phoebe, Miranda, Titania, Oberon, Ariel, Umbriel, Nereid, Proteus, Amalthea, Sedna, Quaoar, Gonggong, Orcus
| Janus, Epimetheus, Pan, Atlas, Prometheus, Pandora, Helene, Calypso, Telesto, Himalia, Elara, Metis, Adrastea, Thebe, Puck, Cordelia, Ophelia, Bianca, Cressida, Desdemona, Juliet, Portia, Rosalind, Belinda, Perdita, Mab, Cupid, Caliban, Sycorax, Prospero, Setebos, Stephano, Trinculo, Francisco, Margaret, Ferdinand, Naiad, Thalassa, Despina, Galatea, Larissa, Halimede, Sao, Laomedeia, Psamathe, Neso, Nix, Hydra, Kerberos, Styx, Dysnomia, Hiiaka, Namaka, Vanth, Weywot, Xiangliu, Varuna, Ixion, Salacia, Ananke, Carme, Pasiphae, Sinope, Lysithea, Leda, Kale, Valetudo, Ymir, Paaliaq, Siarnaq, Tarvos, Kiviuq, Ijiraq, Mundilfari, Skathi, Albiorix, Erriapus, Daphnis, Pallene, Polydeuces, Anthe
| Methone, Aegaeon, Hippocamp`,
w: `A star, not a planet or moon = sun, the sun, sol, sirius, polaris, betelgeuse, alpha centauri, proxima centauri
An asteroid, not a planet, moon or dwarf planet = vesta, pallas, juno, hygiea, psyche, eros, ida, gaspra, bennu, ryugu, itokawa, apophis, arrokoth
A comet, not a moon = halley's comet/halley, hale bopp, shoemaker levy 9
A galaxy, not part of our solar system = milky way, andromeda
Outside our solar system = proxima b, kepler 22b, trappist 1e, 51 pegasi b
Fictional = tatooine, krypton, vulcan, pandora's planet, endor, hoth, arrakis, gallifrey, nibiru, planet x
That's a spacecraft or station = voyager, iss, hubble, sputnik, cassini, juno probe`,
},
{ id: 'pasta', q: 'Name a pasta shape', strip: 'pasta', kind: false,
t: `Spaghetti, Penne, Macaroni, Fusilli, Lasagne/lasagna, Ravioli, Farfalle/bow tie/bowtie/bow ties
| Tortellini, Rigatoni, Linguine/linguini, Fettuccine/fettucine/fettuccini
| Tagliatelle, Orzo, Conchiglie/shells/shell, Gnocchi, Cannelloni, Ziti, Rotini, Vermicelli, Angel hair/capellini, Pappardelle, Orecchiette, Bucatini, Cavatappi, Ditalini, Manicotti, Tortelloni, Gemelli, Radiatori, Rotelle/wagon wheels/ruote, Stelline/stars, Alphabet/alfabeto, Spaghettini, Elbow macaroni/elbows/elbow
| Paccheri, Campanelle, Casarecce, Strozzapreti, Trofie, Cavatelli, Mafaldine/mafalda, Lumaconi, Agnolotti, Cappelletti, Tortiglioni, Mezze maniche, Calamarata, Fregola, Anelli, Anellini, Pastina, Acini di pepe, Garganelli, Pici, Bigoli, Malloreddus, Bavette, Tagliolini, Trenette, Fileja, Busiate, Corzetti, Sorpresine, Lumache, Fiori, Gigli, Sagnarelli, Maltagliati, Quadrucci, Reginette, Zitoni, Candele, Ditali, Mostaccioli
| Strangozzi, Umbricelli, Testaroli, Pizzoccheri, Culurgiones, Casoncelli, Scialatielli, Lorighittas, Cencioni, Croxetti, Passatelli, Anolini, Mandilli, Tajarin, Chitarra/spaghetti alla chitarra, Stringozzi, Cappellacci, Pansoti, Cjarsons, Schlutzkrapfen
| Su filindeu, Lorighittas di morgongiori`,
w: `A sauce or dish, not a shape = bolognese, carbonara, alfredo, pesto, marinara, arrabbiata, puttanesca, mac and cheese, mac n cheese, amatriciana, cacio e pepe
A noodle from Asia, not Italian pasta = ramen, udon, soba, pho, rice noodles, glass noodles, lo mein, chow mein, pad thai, egg noodles
A dumpling, not pasta = pierogi, dumpling, gyoza, wonton, momo
A grain or rice, not pasta = couscous, risotto, rice, quinoa, bulgur`,
},
{ id: 'instrument', q: 'Name a musical instrument', strip: '', kind: true,
t: `Guitar, Piano, Drums/drum kit, Violin, Flute, Trumpet, Saxophone/sax
| Triangle, Kazoo, Cowbell, Theremin, Bagpipes/bagpipe, Didgeridoo/didjeridu
| Cello, Clarinet, Trombone, Harp, Bass/bass guitar, Ukulele, Banjo, Harmonica, Accordion, Tuba, French horn/horn, Oboe, Bassoon, Viola, Double bass/upright bass/contrabass, Xylophone, Tambourine, Organ, Keyboard, Synthesizer/synth, Recorder, Mandolin, Piccolo, Cymbals/cymbal, Glockenspiel, Bongos/bongo, Maracas, Snare drum, Electric guitar, Tuba, Marimba, Harpsichord, Sitar, Steel drum/steel pan/steelpan, Euphonium, Cornet, Timpani/kettle drum, Lute, Castanets, Bugle, Fiddle, Vibraphone/vibes, Conga, Djembe, Tabla, Tin whistle/penny whistle, Pan flute/panpipes/pan pipes, Ocarina, Melodica, Keytar
| Lyre, Zither, Dulcimer, Hurdy-gurdy/hurdy gurdy, Koto, Shamisen, Erhu, Pipa, Guzheng, Balalaika, Bouzouki, Oud, Charango, Kalimba/thumb piano/mbira, Kora, Cajon, Clavichord, Celesta, Harmonium, Concertina, Bandoneon, Flugelhorn, Sousaphone, Alto horn, Cor anglais/english horn, Contrabassoon, Bass clarinet, Shakuhachi, Hang drum/handpan, Washboard, Jaw harp/jew's harp/mouth harp, Bodhran, Uilleann pipes, Spoons, Gong, Sarangi, Veena, Santoor, Hammered dulcimer, Autoharp, Lap steel guitar/pedal steel, Dobro/resonator guitar, Mellotron, Glass harmonica, Bass drum, Sackbut, Shawm, Crumhorn, Theorbo, Viola da gamba, Ondes Martenot, Clavinet, Wurlitzer, Rhodes/fender rhodes, Vuvuzela, Talking drum, Tenor drum, Agogo, Guiro, Cabasa, Claves, Whip/slapstick, Wind chimes, Rainstick, Tubular bells/chimes
| Duduk, Zurna, Ney, Kanun/qanun, Kemenche, Baglama/saz, Rebab, Rebec, Nyckelharpa, Hardanger fiddle, Kantele, Gusli, Bandura, Domra, Tres, Cuatro, Vihuela, Guitarron, Berimbau, Cuica, Pandeiro, Surdo, Txalaparta, Gaida, Serpent, Ophicleide, Cimbalom, Bawu, Hulusi, Sheng, Suona, Dizi, Morin khuur, Igil, Khomus, Gamelan, Angklung, Kulintang, Sape, Bansuri, Shehnai, Nadaswaram, Mridangam, Ghatam, Dhol, Dholak, Tanpura/tambura, Esraj, Rudra veena, Biwa, Sanshin, Taiko, Hichiriki, Sho, Gayageum, Haegeum, Piri, Daegeum, Janggu, Valiha, Ngoni, Balafon, Udu, Tromba marina, Octavina
| Octobass, Stroh violin, Daxophone, Waterphone, Pyrophone, Great stalacpipe organ, Sea organ`,
w: `A singer or band, not an instrument = voice, singer, choir, orchestra, band
Music software or a device, not an instrument = speaker, amplifier/amp, microphone/mic, turntable, record player, metronome, tuner, stereo
Not an instrument = music, note, song, baton, plectrum/pick`,
},
{ id: 'bird', q: 'Name a bird', strip: 'bird', kind: true,
t: `Eagle, Robin, Pigeon, Penguin, Parrot, Owl, Crow, Chicken, Duck, Sparrow, Flamingo, Hawk, Seagull/gull, Swan
| Dodo, Ostrich, Emu, Kiwi, Turkey, Peacock/peafowl/peahen, Hummingbird, Toucan
| Blue jay/jay, Cardinal, Bluebird, Goose, Falcon, Woodpecker, Pelican, Stork, Heron, Crane, Raven, Magpie, Starling, Finch, Goldfinch, Canary, Budgie/budgerigar/parakeet, Cockatoo, Macaw, Cockatiel, Vulture, Condor, Kingfisher, Swallow, Wren, Blackbird, Thrush, Dove, Kookaburra, Puffin, Albatross, Quail, Pheasant, Partridge, Grouse, Hen, Rooster, Lovebird, Mockingbird, Oriole, Warbler, Lark, Skylark, Nightingale, Mallard, Goose, Osprey, Kestrel, Buzzard, Kite, Barn owl, Bald eagle, Snowy owl, Cuckoo, Roadrunner, Cormorant, Ibis, Egret, Sandpiper, Tit/blue tit/great tit, Chickadee, Bullfinch, Chaffinch, Jackdaw, Rook, Mynah/myna/mynah bird, Cassowary, Rhea, Lyrebird, Bird of paradise, Kakapo, Kea, Tern, Plover, Coot, Moorhen, Loon, Grebe, Gannet, Booby, Blue-footed booby/blue footed boobie, Frigatebird/frigate bird, Sparrowhawk, Peregrine falcon/peregrine, Nuthatch, Treecreeper, Woodcock, Snipe, Curlew, Avocet, Oystercatcher, Spoonbill, Roseate spoonbill, Hornbill, Secretary bird, Shoebill, Harpy eagle, Golden eagle
| Hoopoe, Bee-eater/bee eater, Roller, Tanager, Grosbeak, Bunting, Junco, Towhee, Phoebe, Flycatcher, Kingbird, Shrike, Vireo, Waxwing/cedar waxwing, Pipit, Wagtail, Dipper, Redstart, Stonechat, Whinchat, Wheatear, Fieldfare, Redwing, Siskin, Linnet, Twite, Crossbill, Hawfinch, Brambling, Yellowhammer, Corncrake, Bittern, Night heron, Anhinga, Darter, Shearwater, Petrel, Storm petrel, Fulmar, Skua, Jaeger, Auk, Guillemot, Razorbill, Murre, Auklet, Kittiwake, Turnstone, Dunlin, Knot, Godwit, Whimbrel, Lapwing, Killdeer, Dotterel, Phalarope, Stilt, Jacana, Rail, Crake, Gallinule, Bustard, Seriema, Trumpeter, Limpkin, Tinamou, Guan, Curassow, Chachalaca, Megapode, Malleefowl, Mousebird, Trogon, Quetzal, Motmot, Jacamar, Puffbird, Barbet, Honeyguide, Toucanet, Aracari, Wryneck, Flicker, Sapsucker, Potoo, Frogmouth, Nightjar, Whip-poor-will, Swift, Treeswift, Turaco, Go-away-bird, Sandgrouse, Pratincole, Courser, Thick-knee/stone curlew, Sheathbill, Ptarmigan, Capercaillie, Prairie chicken, Sage grouse, Guineafowl, Weaver/weaverbird, Whydah, Widowbird, Munia, Waxbill, Mannikin, Sunbird, Spiderhunter, Honeyeater, Pardalote, Fairywren, Bowerbird, Catbird, Thrasher, Bulbul, Babbler, Laughingthrush, White-eye, Leafbird, Fairy-bluebird, Drongo, Fantail, Monarch flycatcher, Paradise flycatcher, Oxpecker, Wallcreeper, Penduline tit, Bushtit, Long-tailed tit, Bearded reedling, Cisticola, Prinia, Tailorbird, Goldcrest, Firecrest, Kinglet, Gnatcatcher, Dickcissel, Bobolink, Meadowlark, Cowbird, Grackle, Cacique, Oropendola, Manakin, Cotinga, Bellbird, Umbrellabird, Cock-of-the-rock, Antbird, Ovenbird, Woodcreeper, Pitta, Broadbill, Scrubbird, Kakariki, Lorikeet, Rosella, Galah, Corella, Conure, Caique, Lory, Amazon parrot, African grey/african grey parrot, Kaka, Takahe, Weka, Pukeko, Tui, Kokako, Saddleback, Rifleman, Fantail
| Kagu, Shoebill stork, Bearded vulture/lammergeier, Wattled jacana, Sungrebe, Finfoot, Ibisbill, Plains-wanderer, Crab plover, Magellanic plover, Seedsnipe, Mesite, Cuckoo-roller, Ground hornbill, Asity, Sapayoa, Bristlehead, Rockfowl/picathartes, Rockjumper, Sugarbird, Hypocolius, Palmchat, Olive warbler, Wrentit, Dapple-throat, Stitchbird/hihi, Wattlebird, Huia, Moa, Elephant bird, Great auk, Passenger pigeon, Carolina parakeet, Ivory-billed woodpecker, Spix's macaw, Philippine eagle, Steller's sea eagle, Rhinoceros hornbill, Helmeted hornbill, Resplendent quetzal, Superb lyrebird, Marvellous spatuletail, Sword-billed hummingbird, Bee hummingbird
| Hoatzin, Sunbittern, Oilbird, Kiwikiu, Tawny frogmouth`,
w: `A bat, which is a mammal, not a bird = bat, fruit bat, flying fox
An insect, not a bird = butterfly, moth, dragonfly, bee, ladybird/ladybug
A flying reptile, not a bird = pterodactyl, pteranodon, pterosaur
A fictional bird = phoenix, thunderbird, big bird, tweety, woodstock, roc, griffin/gryphon, zazu, iago
A fish, not a bird = flying fish`,
},
{ id: 'veg', q: 'Name a vegetable', strip: '', kind: true,
t: `Carrot, Broccoli, Potato, Lettuce, Onion, Peas/pea, Corn/sweetcorn/maize, Cucumber, Spinach, Tomato, Celery
| Brussels sprouts/brussels sprout/brussel sprouts/brussel sprout, Kale, Cauliflower
| Cabbage, Bell pepper/pepper/capsicum, Green beans/green bean/string beans/french beans, Asparagus, Zucchini/courgette, Eggplant/aubergine, Sweet potato, Garlic, Leek, Radish, Beetroot/beet, Turnip, Parsnip, Pumpkin, Squash, Butternut squash, Artichoke, Mushroom, Okra, Bok choy/pak choi, Chard/swiss chard, Arugula/rocket, Watercress, Yam, Cassava/yuca/manioc, Shallot, Scallion/spring onion/green onion, Fennel, Bean sprouts, Snow peas/mange tout/mangetout, Sugar snap peas, Edamame, Lima bean/butter bean, Chickpea, Lentil, Romaine/cos lettuce, Iceberg lettuce, Red cabbage, Rutabaga/swede, Jalapeno, Chili pepper/chilli, Avocado, Daikon, Collard greens/collards, Mustard greens
| Kohlrabi, Celeriac, Jerusalem artichoke/sunchoke, Jicama, Taro, Endive, Chicory, Radicchio, Frisee, Escarole, Mizuna, Tatsoi, Gai lan/chinese broccoli, Choy sum, Napa cabbage/chinese cabbage, Savoy cabbage, Romanesco, Broccolini/tenderstem, Rapini/broccoli rabe, Salsify, Scorzonera, Lotus root, Bamboo shoots, Water chestnut, Burdock/gobo, Chayote, Bitter melon/bitter gourd, Bottle gourd/calabash, Luffa/loofah, Snake gourd, Drumstick/moringa, Fiddlehead/fiddleheads, Ramps/wild garlic/ramsons, Samphire/sea beans, Purslane, Sorrel, Nettles/nettle, Dandelion greens, Turnip greens, Beet greens, Lamb's lettuce/corn salad/mache, Cardoon, Celtuce, Malanga, Ulluco, Yacon, Arracacha, Tomatillo, Poblano, Habanero, Shishito, Padron pepper, Pattypan squash, Delicata squash, Spaghetti squash, Acorn squash, Kabocha, Hubbard squash, Marrow, Mooli, Black radish, Watermelon radish, Fava bean/broad bean, Runner bean, Yardlong bean/snake bean, Winged bean
| Hamburg parsley/parsley root, Sea kale, Good King Henry, Orache, Mallow, Agretti, Puntarelle, Earth chestnut, Chufa/tiger nut, Hosta shoots, Ostrich fern, Ensete/enset, Konjac/elephant yam, Arrowroot, Ginger, Galangal, Turmeric
| Crosne, Skirret, Mashua, Oca`,
w: `A fruit most people would call a fruit = apple, banana, orange, grape, strawberry, mango, peach, pear, watermelon, cherry, blueberry, pineapple, lemon
A grain, not a vegetable = rice, wheat, oats, barley, quinoa
A herb or spice, not a vegetable = basil, parsley, mint, coriander/cilantro, oregano, thyme, rosemary, pepper corn, cinnamon
A dish, not a vegetable = salad, coleslaw, fries/french fries/chips, ketchup, soup, mashed potatoes
A nut, not a vegetable = walnut, almond, cashew, peanut`,
},
{ id: 'ballsport', q: 'Name a sport played with a ball', strip: '', kind: false,
t: `Soccer/football/association football, Basketball, Tennis, Baseball, Volleyball, Golf, American football/gridiron, Rugby
| Dodgeball, Kickball, Quidditch, Bowling, Pool/billiards/snooker
| Cricket, Hockey/field hockey, Table tennis/ping pong, Handball, Softball, Squash, Water polo, Lacrosse, Netball, Racquetball, Polo, Croquet, Bocce/boules/petanque, Beach volleyball, Rugby league, Rugby union, Australian rules football/aussie rules/afl, Gaelic football, Hurling, Futsal, Padel/paddle tennis, Pickleball, Tetherball, Four square, Rounders, Wallyball, Pinball, Skee-ball/skee ball, Foosball, Bowls/lawn bowls, Wiffle ball/whiffle ball, Stickball, Handball
| Sepak takraw/sepaktakraw/takraw, Korfball, Jai alai/pelota, Basque pelota, Fives, Real tennis, Rackets/racquets, Goalball, Bandy, Camogie, Shinty, Floorball, Underwater rugby, Cycle ball, Roller hockey, Rink hockey, Bossaball, Footvolley, Teqball, Kin-ball/kinball, Spikeball/roundnet, Speedball, Stoolball, Vigoro, Knattleikr, Pesapallo, Lapta, Oina, Brannball, Palant, Throwball, Patball, Eton fives, Rugby sevens, Touch rugby, Tag rugby, Beach soccer, Water basketball, Polocrosse, Horseball, Elephant polo, Canoe polo, Bicycle polo, Motoball, Segway polo, Calcio storico, Royal Shrovetide football, Cuju, Kemari, Harpastum
| Pok-ta-pok/pok ta pok/mesoamerican ballgame, Episkyros, Jeu de paume, Pallone col bracciale, Ba game/the ba, Hurling the silver ball/cornish hurling, Gaelic handball, Wall ball, Sipa, Jianzi
| Chinlone, Ulama`,
w: `Played with a puck or shuttlecock, not a ball = ice hockey, air hockey, badminton, curling
Played with a disc, not a ball = ultimate, ultimate frisbee, frisbee, disc golf
No ball involved = boxing, wrestling, swimming, running, cycling, chess, fencing, judo, karate, skiing, surfing, gymnastics, archery, kabaddi, rowing, ringette, buzkashi, paintball, underwater hockey`,
},
{ id: 'cheese', q: 'Name a cheese', strip: 'cheese', kind: true,
t: `Cheddar, Mozzarella, Parmesan/parmigiano reggiano/parmigiano, Brie, Swiss/emmental/emmentaler, Gouda, Feta, American
| Blue cheese/blue, Cottage cheese, Cream cheese, String cheese, Babybel, Velveeta
| Camembert, Gorgonzola, Stilton, Roquefort, Ricotta, Mascarpone, Halloumi, Provolone, Monterey Jack/jack, Pepper jack, Colby, Colby jack, Edam, Gruyere, Manchego, Pecorino/pecorino romano, Goat cheese/chevre, Paneer, Burrata, Havarti, Muenster/munster, Jarlsberg, Wensleydale, Red Leicester/leicester, Double Gloucester, Lancashire, Cheshire, Asiago, Fontina, Romano, Queso fresco, Raclette, Comte, Taleggio, Limburger, Port Salut, Boursin, Philadelphia, Quark, Bocconcini, Grana Padano, Danish blue, Neufchatel, Fromage frais, Cotija, Oaxaca/quesillo, Queso blanco, Leerdammer, Stracciatella
| Reblochon, Epoisses, Munster-Gerome, Pont-l'Eveque, Livarot, Morbier, Tomme/tomme de savoie, Saint-Nectaire, Cantal, Salers, Beaufort, Abondance, Vacherin/vacherin mont d'or/mont d'or, Brillat-Savarin, Chaource, Langres, Maroilles, Mimolette, Ossau-Iraty, Fourme d'Ambert, Bleu d'Auvergne, Valencay, Crottin de Chavignol/crottin, Sainte-Maure, Banon, Selles-sur-Cher, Pouligny-Saint-Pierre, Caciocavallo, Scamorza, Fiore Sardo, Castelmagno, Montasio, Robiola, Stracchino/crescenza, Bel Paese, Quartirolo, Bra, Piave, Ragusano, Idiazabal, Mahon, Cabrales, Torta del Casar, Tetilla, Zamorano, Roncal, Serra da Estrela, Graviera, Kefalotyri, Kasseri, Manouri, Mizithra, Anthotyros, Kashkaval, Sirene, Oscypek, Bryndza, Tilsit, Butterkase, Bergkase, Allgauer, Appenzeller, Tete de Moine, Sbrinz, Vacherin Fribourgeois, Herve, Chimay, Boerenkaas, Leyden, Maasdam, Old Amsterdam, Gjetost/brunost/brown cheese, Vasterbottensost, Danbo, Esrom, Cornish Yarg/yarg, Caerphilly, Stinking Bishop, Shropshire Blue, Lincolnshire Poacher, Sage Derby, Dorset Blue Vinny, Cashel Blue, Dubliner, Gubbeen, Ardrahan, Cougar Gold, Teleme, Brick, Liederkranz, Juustoleipa/bread cheese, Chhena, Queso de bola, Queso Chihuahua, Requeson, Akkawi, Nabulsi, Labneh, Beyaz peynir, Tulum
| Casu marzu, Pule, Bitto storico, Rush Creek Reserve, Bleu de Termignon, Harzer, Handkase/handkäse, Mainzer, Olomoucke tvaruzky/olomouc cheese, Chura, Byaslag, Smoked moose cheese/moose cheese
| Milbenkase/milbenkäse`,
w: `Not cheese, though it's dairy = butter, milk, yogurt/yoghurt, sour cream, ghee
A cheese dish, not a cheese = fondue, mac and cheese, cheesecake, cheese on toast, quesadilla, nachos, cheese puffs, cheetos, pizza
A brand of snack, not a cheese = cheez its/cheez-it, dairylea, laughing cow, kraft singles, cheese whiz/cheez whiz, goldfish
Not a cheese = tofu`,
},
];
