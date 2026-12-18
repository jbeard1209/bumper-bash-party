// Long Shot question bank, part 5 (same format as bank1.js).
export default [
{ id: 'usstate', q: 'Name a US state', strip: 'state', kind: false,
t: `California, Texas, Florida, New York
| Hawaii, Alaska, Rhode Island, Delaware
| Washington, Oregon, Nevada, Arizona, Utah, Colorado, New Mexico, Idaho, Montana, Wyoming, Ohio, Michigan, Illinois, Indiana, Wisconsin, Minnesota, Iowa, Missouri, Kansas, Nebraska, Oklahoma, Arkansas, Louisiana, Mississippi, Alabama, Georgia, Tennessee, Kentucky, North Carolina, South Carolina, Virginia, Pennsylvania, New Jersey, Massachusetts, Connecticut, Maine, Vermont, New Hampshire, Maryland
| North Dakota, South Dakota, West Virginia
| 
| `,
w: `A city, not a state = new york city, nyc, los angeles, chicago, houston, miami, seattle, boston, dallas, atlanta, las vegas, denver, phoenix, detroit, philadelphia, san francisco
The nation's capital, a district and not a state = washington dc, dc, district of columbia
A US territory, not a state = puerto rico, guam, american samoa, us virgin islands, virgin islands, northern mariana islands
Not a state = dakota, carolina, virginia city, new england, midwest, the south
A Canadian province, not a US state = ontario, quebec, alberta, british columbia, manitoba, saskatchewan, nova scotia
A Mexican state, not a US one = baja california, sonora, chihuahua, jalisco, yucatan`,
},
{ id: 'europe', q: 'Name a country in Europe', strip: '', kind: false,
t: `France, Germany, Italy, Spain, United Kingdom/uk/britain/great britain/england/u k, Portugal, Greece, Ireland/eire/republic of ireland
| Vatican City/vatican/holy see, Monaco, Iceland, Russia
| Netherlands/holland/the netherlands, Belgium, Switzerland, Austria, Poland, Sweden, Norway, Denmark, Finland, Czech Republic/czechia, Hungary, Romania, Bulgaria, Croatia, Serbia, Ukraine, Turkey/turkiye, Scotland, Wales, Northern Ireland, Luxembourg
| Slovakia, Slovenia, Bosnia and Herzegovina/bosnia, Montenegro, Albania, North Macedonia/macedonia, Moldova, Belarus, Lithuania, Latvia, Estonia, Malta, Cyprus, Liechtenstein, San Marino, Andorra, Kosovo
| Georgia, Armenia, Azerbaijan, Kazakhstan
| `,
w: `A city, not a country = paris, london, rome, berlin, madrid, amsterdam, vienna, prague, athens, lisbon, dublin, barcelona, venice
Part of another country, not a country = sicily, sardinia, corsica, bavaria, catalonia, basque country, crete, gibraltar, greenland, faroe islands, isle of man, jersey, guernsey, canary islands, madeira, azores
That's the continent or a union = europe, european union, eu, scandinavia, the balkans, balkans, benelux
A former country = yugoslavia, czechoslovakia, ussr, soviet union, prussia, east germany, west germany
Not a European country = israel, egypt, morocco, iran, iraq, syria, lebanon, canada, usa`,
},
{ id: 'asia', q: 'Name a country in Asia', strip: '', kind: false,
t: `China, Japan, India, South Korea/korea, Thailand, Vietnam, Indonesia, Philippines
| Russia, Turkey/turkiye, Israel, Saudi Arabia, Iran, Mongolia, Singapore
| North Korea, Pakistan, Bangladesh, Nepal, Sri Lanka, Malaysia, Cambodia, Laos, Myanmar/burma, Taiwan, Afghanistan, Iraq, Syria, Jordan, Lebanon, United Arab Emirates/uae/emirates, Qatar, Kuwait, Oman, Yemen, Kazakhstan, Uzbekistan, Bhutan, Maldives
| Kyrgyzstan, Tajikistan, Turkmenistan, Bahrain, Brunei, East Timor/timor-leste/timor leste, Georgia, Armenia, Azerbaijan, Cyprus
| Palestine/state of palestine
| `,
w: `A city, not a country = tokyo, beijing, shanghai, hong kong, bangkok, seoul, mumbai, delhi, dubai, manila, jakarta, kathmandu
Part of another country, not a country = tibet, hong kong, macau, kashmir, bali, borneo, sumatra, java, siberia, okinawa, hokkaido
A former country or empire = siam, ceylon, persia, ussr, soviet union, ottoman empire, mesopotamia
In Oceania, not Asia = australia, new zealand, papua new guinea, fiji
In Africa, not Asia = egypt, ethiopia, somalia, sudan, morocco
That's the continent or a region = asia, southeast asia, middle east, east asia, south asia, central asia, the gulf, arabia`,
},
{ id: 'americas', q: 'Name a country in North or South America', strip: '', kind: false,
t: `United States/usa/us/america/united states of america/u s a, Canada, Mexico, Brazil, Argentina
| Cuba, Jamaica, Greenland, Panama
| Chile, Peru, Colombia, Venezuela, Ecuador, Bolivia, Paraguay, Uruguay, Guatemala, Honduras, El Salvador, Nicaragua, Costa Rica, Dominican Republic, Haiti, Bahamas/the bahamas, Puerto Rico
| Belize, Guyana, Suriname, Barbados, Trinidad and Tobago/trinidad, Grenada, Saint Lucia/st lucia, Dominica, Antigua and Barbuda/antigua
| Saint Kitts and Nevis/st kitts and nevis/st kitts, Saint Vincent and the Grenadines/st vincent
| French Guiana`,
w: `Part of another country, not a country itself = hawaii, alaska, quebec, patagonia, tierra del fuego, bermuda, aruba, curacao, martinique, guadeloupe, cayman islands, virgin islands, falkland islands, falklands
A city, not a country = rio de janeiro, buenos aires, lima, bogota, havana, toronto, new york, mexico city, sao paulo
That's a continent or region = america, north america, south america, central america, latin america, caribbean, the caribbean, west indies
Not in the Americas = spain, portugal, philippines, iceland`,
},
{ id: 'nfl', q: 'Name an NFL team', strip: '', kind: false,
t: `Dallas Cowboys/cowboys/dallas, New England Patriots/patriots/pats/new england, Green Bay Packers/packers/green bay, Kansas City Chiefs/chiefs/kansas city, San Francisco 49ers/49ers/niners/forty niners/san francisco, Pittsburgh Steelers/steelers/pittsburgh, Philadelphia Eagles/eagles/philadelphia/philly
| Buffalo Bills/bills/buffalo, Seattle Seahawks/seahawks/seattle
| New York Giants/giants, New York Jets/jets, Miami Dolphins/dolphins/miami, Chicago Bears/bears/chicago, Denver Broncos/broncos/denver, Baltimore Ravens/ravens/baltimore, Las Vegas Raiders/raiders/oakland raiders/las vegas, Los Angeles Rams/rams/la rams, Los Angeles Chargers/chargers/san diego chargers/la chargers, Detroit Lions/lions/detroit, Minnesota Vikings/vikings/minnesota, Cincinnati Bengals/bengals/cincinnati, Cleveland Browns/browns/cleveland, Indianapolis Colts/colts/indianapolis/indy, Tampa Bay Buccaneers/buccaneers/bucs/tampa bay, New Orleans Saints/saints/new orleans, Atlanta Falcons/falcons/atlanta, Carolina Panthers/panthers/carolina, Arizona Cardinals/cardinals/arizona, Washington Commanders/commanders/washington/washington redskins/redskins
| Houston Texans/texans/houston, Tennessee Titans/titans/tennessee/houston oilers/oilers, Jacksonville Jaguars/jaguars/jags/jacksonville
| 
| `,
w: `A college team, not an NFL team = alabama crimson tide, crimson tide, ohio state buckeyes, buckeyes, notre dame, fighting irish, michigan wolverines, texas longhorns, longhorns
Not an NFL team = los angeles lakers, lakers, yankees, red sox, celtics, warriors, knicks, bulls
A former name of a moved team = st louis rams, baltimore colts, st louis cardinals
Not a real NFL team = london monarchs, toronto argonauts, montreal alouettes`,
},
{ id: 'nba', q: 'Name an NBA team', strip: '', kind: false,
t: `Los Angeles Lakers/lakers/la lakers, Boston Celtics/celtics/boston, Chicago Bulls/bulls/chicago, Golden State Warriors/warriors/golden state/dubs, Miami Heat/heat/miami, New York Knicks/knicks/new york
| Toronto Raptors/raptors/toronto, Brooklyn Nets/nets/brooklyn/new jersey nets
| Los Angeles Clippers/clippers/la clippers, Phoenix Suns/suns/phoenix, Dallas Mavericks/mavericks/mavs/dallas, San Antonio Spurs/spurs/san antonio, Houston Rockets/rockets/houston, Denver Nuggets/nuggets/denver, Milwaukee Bucks/bucks/milwaukee, Philadelphia 76ers/76ers/sixers/philadelphia/philly, Cleveland Cavaliers/cavaliers/cavs/cleveland, Detroit Pistons/pistons/detroit, Atlanta Hawks/hawks/atlanta, Orlando Magic/magic/orlando, Oklahoma City Thunder/thunder/okc/oklahoma city, Portland Trail Blazers/trail blazers/blazers/portland, Utah Jazz/jazz/utah, Sacramento Kings/kings/sacramento, Minnesota Timberwolves/timberwolves/wolves/minnesota, Memphis Grizzlies/grizzlies/memphis, Indiana Pacers/pacers/indiana, Washington Wizards/wizards/washington
| New Orleans Pelicans/pelicans/new orleans, Charlotte Hornets/hornets/charlotte/charlotte bobcats/bobcats
| Seattle SuperSonics/supersonics/sonics/seattle
| `,
w: `A WNBA or college team, not NBA = las vegas aces, aces, new york liberty, liberty, duke blue devils, duke, kentucky wildcats, north carolina tar heels
Not an NBA team = harlem globetrotters, globetrotters, monstars, tune squad
Not a basketball team = dallas cowboys, cowboys, yankees, patriots, red sox, packers`,
},
{ id: 'mlb', q: 'Name an MLB baseball team', strip: '', kind: false,
t: `New York Yankees/yankees, Boston Red Sox/red sox, Los Angeles Dodgers/dodgers, Chicago Cubs/cubs, San Francisco Giants/giants
| Toronto Blue Jays/blue jays/jays, Chicago White Sox/white sox
| New York Mets/mets, St. Louis Cardinals/cardinals/st louis cardinals, Atlanta Braves/braves, Houston Astros/astros, Philadelphia Phillies/phillies, Texas Rangers/rangers, Seattle Mariners/mariners, Detroit Tigers/tigers, Cleveland Guardians/guardians/cleveland indians/indians, Baltimore Orioles/orioles, Oakland Athletics/athletics/oakland a's/a's/as, Minnesota Twins/twins, Cincinnati Reds/reds, Pittsburgh Pirates/pirates, Milwaukee Brewers/brewers, San Diego Padres/padres, Arizona Diamondbacks/diamondbacks/d backs, Colorado Rockies/rockies, Kansas City Royals/royals, Los Angeles Angels/angels/anaheim angels, Tampa Bay Rays/rays/tampa bay devil rays, Miami Marlins/marlins/florida marlins, Washington Nationals/nationals/nats
| Montreal Expos/expos
| Brooklyn Dodgers/brooklyn robins
| Seattle Pilots`,
w: `Not a baseball team = lakers, celtics, cowboys, patriots, packers, knicks, bulls, warriors, chiefs, steelers
A minor league or fictional team = durham bulls, toledo mud hens, savannah bananas, cleveland spiders`,
},
{ id: 'president', q: 'Name a US president', strip: '', kind: false,
t: `George Washington/washington, Abraham Lincoln/lincoln/abe lincoln, Barack Obama/obama, Donald Trump/trump, Joe Biden/biden, John F. Kennedy/kennedy/jfk/john kennedy, Ronald Reagan/reagan
| Bill Clinton/clinton, George W. Bush/george bush/bush/w bush, George H. W. Bush/bush senior/hw bush/george hw bush, Franklin D. Roosevelt/fdr/franklin roosevelt/roosevelt, Theodore Roosevelt/teddy roosevelt/teddy, Thomas Jefferson/jefferson, Richard Nixon/nixon, Jimmy Carter/carter
| John Adams/adams, James Madison/madison, James Monroe/monroe, Andrew Jackson/jackson, Ulysses S. Grant/grant/ulysses grant, Woodrow Wilson/wilson, Harry S. Truman/truman/harry truman, Dwight D. Eisenhower/eisenhower/ike, Lyndon B. Johnson/lbj/lyndon johnson, Gerald Ford/ford
| John Quincy Adams, Martin Van Buren/van buren, William Henry Harrison, James K. Polk/polk, Andrew Johnson, Grover Cleveland/cleveland, William McKinley/mckinley, William Howard Taft/taft, Warren G. Harding/harding, Calvin Coolidge/coolidge, Herbert Hoover/hoover
| John Tyler/tyler, Zachary Taylor/taylor, Millard Fillmore/fillmore, Franklin Pierce/pierce, James Buchanan/buchanan, Rutherford B. Hayes/hayes, James A. Garfield/garfield, Benjamin Harrison
| Chester A. Arthur/chester arthur/arthur`,
w: `A vice president who never became president = kamala harris, harris, dick cheney, al gore, mike pence, aaron burr, hubert humphrey, walter mondale, dan quayle, jd vance
A founding father who was never president = benjamin franklin, alexander hamilton, hamilton, john hancock, john jay
Lost the election, never president = hillary clinton, john mccain, mitt romney, john kerry, bob dole, michael dukakis
Not a US president = martin luther king, winston churchill, queen elizabeth`,
},
{ id: 'hp', q: 'Name a Harry Potter character', strip: '', kind: false,
t: `Harry Potter/harry, Hermione Granger/hermione, Ron Weasley/ron, Albus Dumbledore/dumbledore, Lord Voldemort/voldemort/tom riddle/you know who/he who must not be named, Severus Snape/snape, Hagrid/rubeus hagrid
| Dobby, Hedwig, Moaning Myrtle/myrtle, Fluffy
| Draco Malfoy/draco/malfoy, Sirius Black/sirius, Remus Lupin/lupin, Neville Longbottom/neville, Luna Lovegood/luna, Ginny Weasley/ginny, Fred Weasley/fred, George Weasley/george, Percy Weasley, Bill Weasley, Charlie Weasley, Molly Weasley/mrs weasley, Arthur Weasley/mr weasley, Minerva McGonagall/mcgonagall, Bellatrix Lestrange/bellatrix, Lucius Malfoy/lucius, Narcissa Malfoy, Cedric Diggory/cedric, Cho Chang, Dudley Dursley/dudley, Vernon Dursley/uncle vernon, Petunia Dursley/aunt petunia, Lily Potter, James Potter, Peter Pettigrew/wormtail/scabbers, Dolores Umbridge/umbridge, Gilderoy Lockhart/lockhart, Argus Filch/filch, Mrs Norris, Kreacher, Buckbeak, Nagini, Crookshanks, Fawkes, Viktor Krum/krum, Fleur Delacour/fleur, Mad-Eye Moody/moody/alastor moody, Nymphadora Tonks/tonks, Cornelius Fudge/fudge, Horace Slughorn/slughorn, Quirrell/professor quirrell, Sybill Trelawney/trelawney, Gellert Grindelwald/grindelwald, Newt Scamander/newt, Seamus Finnigan/seamus, Dean Thomas, Lavender Brown, Oliver Wood, Peeves, Nearly Headless Nick/nick, Dementors, Griphook, Aragog, Grawp, Firenze, Kingsley Shacklebolt/kingsley, Pomona Sprout/professor sprout, Filius Flitwick/flitwick, Madam Pomfrey/pomfrey, Madam Hooch, Ollivander, Barty Crouch, Regulus Black, Lee Jordan
| Aberforth Dumbledore/aberforth, Ariana Dumbledore, Bathilda Bagshot, Xenophilius Lovegood, Rita Skeeter, Mundungus Fletcher, Hannah Abbott, Ernie Macmillan, Justin Finch-Fletchley, Zacharias Smith, Padma Patil, Parvati Patil, Romilda Vane, Cormac McLaggen, Marcus Flint, Vincent Crabbe/crabbe, Gregory Goyle/goyle, Pansy Parkinson, Blaise Zabini, Theodore Nott, Antonin Dolohov, Fenrir Greyback, Rodolphus Lestrange, Amycus Carrow, Alecto Carrow, Yaxley, Augustus Rookwood, Igor Karkaroff/karkaroff, Olympe Maxime/madame maxime, Ludo Bagman, Bertha Jorkins, Amos Diggory, Rufus Scrimgeour, Pius Thicknesse, Arabella Figg/mrs figg, Winky, Hokey, Kingsley, Charity Burbage, Teddy Lupin, Scorpius Malfoy, Albus Severus Potter, Rose Weasley, Hugo Weasley, Bill, Gabrielle Delacour, Dennis Creevey, Colin Creevey, Katie Bell, Angelina Johnson, Alicia Spinnet, Stan Shunpike, Ernie Prang, Tom the barman, Madam Rosmerta, Madam Malkin, Mr Borgin, Gregorovitch, Gornuk, The Fat Lady/fat lady, The Bloody Baron/bloody baron, The Grey Lady/grey lady/helena ravenclaw, The Fat Friar/fat friar, Sir Cadogan, Godric Gryffindor, Salazar Slytherin, Helga Hufflepuff, Rowena Ravenclaw
| Mafalda Hopkirk, Dirk Cresswell, Elphias Doge, Mary Cattermole, Reginald Cattermole, Dedalus Diggle, Hestia Jones, Sturgis Podmore, Emmeline Vance, Marietta Edgecombe, Michael Corner, Terry Boot, Anthony Goldstein, Eloise Midgen, Kenneth Towler, Mykew Gregorovitch, Bane, Ronan, Magorian, Errol, Pigwidgeon/pig, Hermes, Trevor, Norbert/norberta, Tenebrus
| Wilhelmina Grubbly-Plank, Cuthbert Binns/professor binns`,
w: `From another series, not Harry Potter = gandalf, frodo, percy jackson, katniss, bilbo, aslan, merlin
An actor, not a character = daniel radcliffe, emma watson, rupert grint, alan rickman, maggie smith, tom felton
The author = jk rowling, j k rowling, rowling
A place or thing, not a character = hogwarts, gryffindor, slytherin, hufflepuff, ravenclaw, quidditch, diagon alley, hogsmeade, azkaban, nimbus 2000, golden snitch, snitch, elder wand, horcrux`,
},
{ id: 'starwars', q: 'Name a Star Wars character', strip: '', kind: false,
t: `Luke Skywalker/luke, Darth Vader/vader/anakin skywalker/anakin, Han Solo/han, Princess Leia/leia/leia organa, Yoda, Chewbacca/chewie, Obi-Wan Kenobi/obi wan/obiwan/ben kenobi/kenobi, R2-D2/r2d2/r2 d2/r2, C-3PO/c3po/c 3po/threepio
| Baby Yoda/grogu/the child, Jar Jar Binks/jar jar, Ewok/ewoks/wicket, Jabba the Hutt/jabba
| Darth Maul/maul, Boba Fett/boba, Jango Fett/jango, Emperor Palpatine/palpatine/darth sidious/sidious/the emperor, Padme Amidala/padme/amidala/queen amidala, Mace Windu/windu, Qui-Gon Jinn/qui gon/quigon, Count Dooku/dooku/darth tyranus, General Grievous/grievous, Lando Calrissian/lando, Rey, Finn, Poe Dameron/poe, Kylo Ren/ben solo, BB-8/bb8/bb 8, Snoke, General Hux/hux, Captain Phasma/phasma, Rose Tico, Maz Kanata, Din Djarin/the mandalorian/mando, Ahsoka Tano/ahsoka, Cassian Andor/andor, Jyn Erso/jyn, K-2SO/k2so, Chirrut Imwe, Saw Gerrera, Grand Moff Tarkin/tarkin, Admiral Ackbar/ackbar, Greedo, Wedge Antilles/wedge, Biggs Darklighter, Watto, Sebulba, Nute Gunray, Shmi Skywalker, Owen Lars/uncle owen, Beru Lars/aunt beru, Bossk, IG-88, Dengar, Captain Rex/rex, Cad Bane, Asajj Ventress/ventress, Kanan Jarrus/kanan, Ezra Bridger/ezra, Hera Syndulla/hera, Sabine Wren/sabine, Zeb, Chopper, Grand Admiral Thrawn/thrawn, Moff Gideon, Bo-Katan, Cara Dune, Greef Karga, Fennec Shand, Kuiil, IG-11, Nien Nunb, Mon Mothma, Bail Organa, Plo Koon, Ki-Adi-Mundi, Kit Fisto, Aayla Secura, Luminara Unduli, Shaak Ti, Savage Opress, Darth Plagueis/plagueis, Darth Bane, Revan, Starkiller, Cal Kestis
| Bib Fortuna, Salacious Crumb, Max Rebo, Sy Snootles, Oola, Lobot, Porkins, Dak Ralter, Zuckuss, 4-LOM, Hondo Ohnaka, Embo, Aurra Sing, Zam Wesell, Dexter Jettster, Lama Su, Taun We, Boss Nass, Captain Panaka, Sio Bibble, Wat Tambor, San Hill, Poggle the Lesser, Mas Amedda, Orson Krennic/krennic, Bodhi Rook, Baze Malbus, Enfys Nest, Qi'ra, Tobias Beckett/beckett, L3-37, Dryden Vos, DJ, Vice Admiral Holdo/holdo, Lor San Tekka, Unkar Plutt, Jannah, Zorii Bliss, Babu Frik, Allegiant General Pryde, Cere Junda, Second Sister, Fifth Brother, Reva, Grand Inquisitor, Barriss Offee, Even Piell, Yaddle, Morgan Elsbeth, Baylan Skoll, Shin Hati, Omega, Hunter, Wrecker, Tech, Crosshair, Echo, Hevy, Fives, Cut Lawquane, Quinlan Vos, Pong Krell, Jocasta Nu, Luthen Rael/luthen, Dedra Meero, Syril Karn, Kino Loy, Maarva Andor, Vel Sartha, Cinta Kaz, Bix Caleen
| Yarael Poof, Teebo, Paploo, Logray, Kneesaa, Garindan, Ponda Baba, Dr Evazan, Ackmena
| Tarfful`,
w: `From Star Trek, not Star Wars = spock, captain kirk, kirk, picard, data, worf, uhura
An actor, not a character = mark hamill, harrison ford, carrie fisher, ewan mcgregor, natalie portman, hayden christensen, daisy ridley, adam driver, pedro pascal
The creator = george lucas, lucas
A thing or place, not a character = lightsaber, death star, millennium falcon, tatooine, hoth, endor, the force, x wing, tie fighter, stormtrooper, clone trooper, jedi, sith, droid, wookiee`,
},
{ id: 'mcu', q: 'Name a Marvel Cinematic Universe movie', strip: '', kind: false,
t: `Avengers: Endgame/endgame/avengers endgame, Avengers: Infinity War/infinity war, The Avengers/avengers, Iron Man, Black Panther, Spider-Man: No Way Home/no way home, Guardians of the Galaxy/guardians
| Thor: Ragnarok/ragnarok, Deadpool & Wolverine/deadpool and wolverine/deadpool 3
| Iron Man 2, Iron Man 3, The Incredible Hulk/incredible hulk, Thor, Thor: The Dark World/the dark world, Thor: Love and Thunder/love and thunder, Captain America: The First Avenger/the first avenger, Captain America: The Winter Soldier/winter soldier, Captain America: Civil War/civil war, Captain America: Brave New World/brave new world, Avengers: Age of Ultron/age of ultron, Ant-Man/ant man, Ant-Man and the Wasp/ant man and the wasp, Ant-Man and the Wasp: Quantumania/quantumania, Guardians of the Galaxy Vol. 2/guardians 2/guardians of the galaxy 2, Guardians of the Galaxy Vol. 3/guardians 3/guardians of the galaxy 3, Doctor Strange/dr strange, Doctor Strange in the Multiverse of Madness/multiverse of madness, Spider-Man: Homecoming/homecoming, Spider-Man: Far From Home/far from home, Captain Marvel, The Marvels, Black Widow, Black Panther: Wakanda Forever/wakanda forever, Shang-Chi and the Legend of the Ten Rings/shang chi, Eternals, Thunderbolts/thunderbolts*
| The Fantastic Four: First Steps/fantastic four first steps/first steps
| 
| `,
w: `A Sony or Fox Marvel film, not part of the MCU = venom, morbius, madame web, kraven the hunter, logan, x men, deadpool, deadpool 2, fantastic four, the amazing spider man, spider man into the spider verse, into the spider verse
A Marvel TV show, not a movie = wandavision, loki, the falcon and the winter soldier, hawkeye, moon knight, ms marvel, she hulk, secret invasion, echo, agatha all along, daredevil
A DC movie, not Marvel = the dark knight, batman, man of steel, wonder woman, aquaman, joker, the batman, justice league, superman, the suicide squad, shazam`,
},
{ id: 'beatles', q: 'Name a Beatles song', strip: '', kind: false,
t: `Hey Jude, Let It Be, Yesterday, Come Together, Here Comes the Sun, Yellow Submarine, Help!/help, Twist and Shout, All You Need Is Love, I Want to Hold Your Hand
| Octopus's Garden/octopuses garden, Ob-La-Di Ob-La-Da/obladi oblada/ob la di ob la da, Penny Lane
| Strawberry Fields Forever/strawberry fields, Eleanor Rigby, A Hard Day's Night/hard days night, Can't Buy Me Love, Love Me Do, She Loves You, Something, Blackbird, Lucy in the Sky with Diamonds/lucy in the sky, Across the Universe, Get Back, The Long and Winding Road/long and winding road, Ticket to Ride, Day Tripper, We Can Work It Out, Paperback Writer, Revolution, While My Guitar Gently Weeps, Norwegian Wood, In My Life, Michelle, Drive My Car, Nowhere Man, Back in the U.S.S.R./back in the ussr, Helter Skelter, Sgt. Pepper's Lonely Hearts Club Band/sgt peppers lonely hearts club band/sergeant pepper, With a Little Help from My Friends/with a little help, A Day in the Life, I Am the Walrus, Magical Mystery Tour, The Fool on the Hill/fool on the hill, Hello Goodbye, Got to Get You into My Life, Here There and Everywhere, Taxman, Eight Days a Week, I Saw Her Standing There, Please Please Me, From Me to You, All My Loving, And I Love Her, I Feel Fine, Don't Let Me Down, The Ballad of John and Yoko, I Want You (She's So Heavy)/i want you, Golden Slumbers, Carry That Weight, The End, Because, Oh! Darling/oh darling, Maxwell's Silver Hammer, Dear Prudence, Julia, Rocky Raccoon, I Will, Birthday, Martha My Dear, Glass Onion, Mother Nature's Son, Good Night, Tomorrow Never Knows, Rain, Lady Madonna, Hey Bulldog, Free as a Bird, Now and Then, Two of Us, Dig a Pony, I've Got a Feeling, Things We Said Today, If I Fell, You've Got to Hide Your Love Away, I'm a Loser, No Reply, Baby's in Black, Rock and Roll Music, Mr. Moonlight, I Should Have Known Better, Tell Me Why, Run for Your Life, Girl, You Won't See Me, Think for Yourself, The Word, What Goes On, I'm Looking Through You, Wait, If I Needed Someone, Good Day Sunshine, For No One, And Your Bird Can Sing, She Said She Said, Doctor Robert, I'm Only Sleeping, Love You To, Getting Better, Fixing a Hole, She's Leaving Home, Being for the Benefit of Mr. Kite!/being for the benefit of mr kite, Within You Without You, When I'm Sixty-Four/when im 64/when im sixty four, Lovely Rita, Good Morning Good Morning, Baby You're a Rich Man, Blue Jay Way, Your Mother Should Know, Flying, Sexy Sadie, Happiness Is a Warm Gun, Piggies, Savoy Truffle, Cry Baby Cry, Revolution 9, Honey Pie, Long Long Long, Yer Blues, Everybody's Got Something to Hide, Why Don't We Do It in the Road, I'm So Tired, Don't Pass Me By, Wild Honey Pie, The Continuing Story of Bungalow Bill/bungalow bill, Sun King, Mean Mr. Mustard, Polythene Pam, She Came In Through the Bathroom Window, Her Majesty, You Never Give Me Your Money, Old Brown Shoe, I Me Mine, For You Blue, One After 909, Maggie Mae, Dig It
| Boys, Chains, Anna (Go to Him)/anna, Misery, Ask Me Why, There's a Place, P.S. I Love You/ps i love you, Do You Want to Know a Secret, A Taste of Honey, Hold Me Tight, It Won't Be Long, All I've Got to Do, Don't Bother Me, Little Child, Till There Was You, Please Mister Postman, Roll Over Beethoven, You Really Got a Hold on Me, I Wanna Be Your Man, Devil in Her Heart, Not a Second Time, Money (That's What I Want), I'll Cry Instead, I'll Be Back, Any Time at All, When I Get Home, You Can't Do That, Every Little Thing, I Don't Want to Spoil the Party, What You're Doing, Words of Love, Honey Don't, Kansas City, Everybody's Trying to Be My Baby, Another Girl, The Night Before, You Like Me Too Much, Tell Me What You See, I've Just Seen a Face, Act Naturally, It's Only Love, Dizzy Miss Lizzy, I Need You, Yes It Is, I'm Down, This Boy, Thank You Girl, I Call Your Name, Slow Down, Matchbox, Long Tall Sally, She's a Woman, The Inner Light, Only a Northern Song, It's All Too Much, All Together Now, You Know My Name (Look Up the Number), Real Love, Christmas Time (Is Here Again)
| `,
w: `A John Lennon solo song, not the Beatles = imagine, instant karma, jealous guy, give peace a chance, working class hero, happy xmas, woman, watching the wheels
A Paul McCartney or Wings song, not the Beatles = live and let die, band on the run, maybe im amazed, jet, silly love songs, mull of kintyre, wonderful christmastime, ebony and ivory
A George Harrison solo song = my sweet lord, what is life, got my mind set on you, all things must pass
An album, not a song = abbey road, revolver, rubber soul, the white album, white album, sgt peppers, sergeant peppers, please please me album
Another band's song = satisfaction, bohemian rhapsody, stairway to heaven, wonderwall, paint it black, my generation`,
},
{ id: 'dinosaur', q: 'Name a dinosaur', strip: '', kind: false,
t: `Tyrannosaurus rex/t rex/trex/tyrannosaurus/t-rex, Triceratops, Velociraptor/raptor, Stegosaurus, Brachiosaurus, Spinosaurus, Diplodocus, Ankylosaurus
| Brontosaurus, Argentinosaurus, Microraptor
| Allosaurus, Apatosaurus, Iguanodon, Parasaurolophus, Pachycephalosaurus, Carnotaurus, Dilophosaurus, Gallimimus, Giganotosaurus, Deinonychus, Utahraptor, Compsognathus, Oviraptor, Protoceratops, Styracosaurus, Therizinosaurus, Baryonyx, Edmontosaurus, Maiasaura, Corythosaurus, Albertosaurus, Ceratosaurus, Megalosaurus, Herrerasaurus, Coelophysis, Plateosaurus, Sauropod, Mamenchisaurus, Camarasaurus, Dreadnoughtus, Patagotitan, Kentrosaurus, Euoplocephalus, Nodosaurus, Troodon, Struthiomimus, Ornithomimus, Suchomimus, Irritator, Mapusaurus, Tarbosaurus, Daspletosaurus, Gorgosaurus, Yutyrannus, Dracorex, Stygimoloch, Psittacosaurus, Pentaceratops, Torosaurus, Chasmosaurus, Centrosaurus, Pachyrhinosaurus, Einiosaurus, Lambeosaurus, Hadrosaurus, Shantungosaurus, Ouranosaurus, Amargasaurus, Nigersaurus, Saltasaurus, Titanosaurus, Sauroposeidon, Supersaurus, Seismosaurus, Ultrasaurus, Abelisaurus, Majungasaurus, Rugops, Sinosauropteryx, Archaeopteryx, Anchiornis, Caudipteryx, Citipati
| Achillobator, Austroraptor, Buitreraptor, Dakotaraptor, Pyroraptor, Saurornitholestes, Bambiraptor, Sinornithosaurus, Zhenyuanlong, Halszkaraptor, Deinocheirus, Nothronychus, Alxasaurus, Falcarius, Mononykus, Shuvuuia, Alvarezsaurus, Gigantoraptor, Anzu, Khaan, Conchoraptor, Guanlong, Dilong, Proceratosaurus, Monolophosaurus, Cryolophosaurus, Sinraptor, Yangchuanosaurus, Torvosaurus, Eustreptospondylus, Concavenator, Acrocanthosaurus, Carcharodontosaurus, Tyrannotitan, Meraxes, Ekrixinatosaurus, Aucasaurus, Skorpiovenator, Masiakasaurus, Noasaurus, Elaphrosaurus, Limusaurus, Eoraptor, Staurikosaurus, Saturnalia, Pisanosaurus, Lesothosaurus, Heterodontosaurus, Tianyulong, Scelidosaurus, Scutellosaurus, Minmi, Gargoyleosaurus, Gastonia, Polacanthus, Sauropelta, Edmontonia, Borealopelta, Zuul, Saichania, Pinacosaurus, Tarchia, Talarurus, Huayangosaurus, Tuojiangosaurus, Dacentrurus, Miragaia, Gigantspinosaurus, Wuerhosaurus, Hypsilophodon, Thescelosaurus, Leaellynasaura, Orodromeus, Tenontosaurus, Camptosaurus, Dryosaurus, Muttaburrasaurus, Altirhinus, Probactrosaurus, Gryposaurus, Brachylophosaurus, Kritosaurus, Saurolophus, Prosaurolophus, Tsintaosaurus, Olorotitan, Hypacrosaurus, Charonosaurus, Velafrons, Kosmoceratops, Utahceratops, Nasutoceratops, Diabloceratops, Zuniceratops, Achelousaurus, Avaceratops, Leptoceratops, Montanoceratops, Bagaceratops, Yinlong, Homalocephale, Prenocephale, Stegoceras, Wannanosaurus, Shunosaurus, Omeisaurus, Barapasaurus, Vulcanodon, Cetiosaurus, Dicraeosaurus, Brachytrachelopan, Barosaurus, Haplocanthosaurus, Europasaurus, Giraffatitan, Ampelosaurus, Rapetosaurus, Isisaurus, Opisthocoelicaudia, Alamosaurus, Paralititan, Futalognkosaurus, Puertasaurus, Mussaurus, Riojasaurus, Massospondylus, Lufengosaurus, Anchisaurus, Thecodontosaurus, Efraasia
| Qianzhousaurus, Bistahieversor, Lythronax, Teratophoneus, Nanuqsaurus, Zhuchengtyrannus, Alioramus, Eotyrannus, Kileskus, Xiongguanlong, Moros, Timurlengia, Suskityrannus, Dynamoterror, Thanatotheristes, Daspletosaurus horneri, Spectrovenator, Chilesaurus, Yi qi/yi, Ambopteryx, Epidexipteryx, Scansoriopteryx, Pedopenna, Xiaotingia, Aurornis, Serikornis, Changyuraptor, Hesperonychus, Zanabazar, Velociraptor osmolskae, Linheraptor, Tsaagan, Mahakala, Rahonavis, Balaur, Unenlagia, Neuquenraptor
| Bajadasaurus, Iguanacolossus`,
w: `A flying reptile, not a dinosaur = pterodactyl, pteranodon, pterosaur, quetzalcoatlus, dimorphodon, rhamphorhynchus
A sea reptile, not a dinosaur = plesiosaur, plesiosaurus, mosasaur, mosasaurus, ichthyosaur, ichthyosaurus, liopleurodon, kronosaurus, elasmosaurus
A prehistoric mammal, not a dinosaur = woolly mammoth, mammoth, mastodon, sabertooth, smilodon, megatherium, woolly rhino
Older than the dinosaurs, not a dinosaur = dimetrodon, edaphosaurus, trilobite, gorgonopsid, lystrosaurus
A crocodile relative, not a dinosaur = sarcosuchus, deinosuchus, postosuchus, prestosuchus
A fictional dinosaur = indominus rex, indoraptor, barney, godzilla, rex, littlefoot, dino`,
},
{ id: 'simpsons', q: 'Name a Simpsons character', strip: '', kind: false,
t: `Homer Simpson/homer, Marge Simpson/marge, Bart Simpson/bart, Lisa Simpson/lisa, Maggie Simpson/maggie, Mr. Burns/mr burns/montgomery burns/burns
| Santa's Little Helper/santas little helper, Snowball II/snowball, Hans Moleman/moleman
| Ned Flanders/flanders/ned, Moe Szyslak/moe, Apu Nahasapeemapetilon/apu, Milhouse Van Houten/milhouse, Krusty the Clown/krusty, Sideshow Bob/bob, Waylon Smithers/smithers, Barney Gumble/barney, Chief Wiggum/wiggum/clancy wiggum, Ralph Wiggum/ralph, Nelson Muntz/nelson, Principal Skinner/skinner/seymour skinner, Edna Krabappel/mrs krabappel/krabappel, Groundskeeper Willie/willie, Comic Book Guy, Abe Simpson/grampa/grampa simpson/abraham simpson, Patty Bouvier/patty, Selma Bouvier/selma, Lenny Leonard/lenny, Carl Carlson/carl, Otto Mann/otto, Dr. Hibbert/dr hibbert, Dr. Nick/dr nick, Mayor Quimby/quimby, Fat Tony, Kent Brockman/brockman, Troy McClure, Lionel Hutz, Professor Frink/frink, Martin Prince/martin, Itchy, Scratchy, Itchy and Scratchy, Rod Flanders/rod, Todd Flanders/todd, Maude Flanders/maude, Superintendent Chalmers/chalmers, Reverend Lovejoy/lovejoy, Helen Lovejoy, Cletus, Disco Stu, Duffman, Bumblebee Man, Gil, Jimbo Jones/jimbo, Kearney, Dolph, Sideshow Mel, Lou, Eddie, Snake, Squeaky Voiced Teen, Kang, Kodos, Mona Simpson, Herb Powell, Jacqueline Bouvier, Agnes Skinner, Ms. Hoover/miss hoover, Lunchlady Doris/doris, Captain McCallister/the sea captain, Crazy Cat Lady, Old Jewish Man, Jasper, Artie Ziff, Frank Grimes/grimey, Rainier Wolfcastle/wolfcastle, Lurleen Lumpkin, Manjula, Bleeding Gums Murphy, Mr. Largo, Sherri, Terri, Uter, Wendell, Database, Janey, Allison Taylor, Jessica Lovejoy, Lindsey Naegle, Judge Snyder, Blue Haired Lawyer, Plopper/spider pig
| Brandine, Raphael, Gil Gunderson, Johnny Tightlips, Legs, Louie, Kirk Van Houten, Luann Van Houten, Akira, Arnie Pye, Booberella, Cookie Kwan, Dewey Largo, Drederick Tatum, Gunter, Ernst, Herman, Jebediah Springfield, Ling Bouvier, Lugash, Nick Riviera, Shauna Chalmers, Surly, Ugolin, Wiseguy, Yes Guy, Benjamin, Doug, Gary
| `,
w: `From Family Guy, not The Simpsons = peter griffin, stewie, brian griffin, lois griffin, meg griffin, quagmire
From Futurama, not The Simpsons = bender, fry, leela, zoidberg, professor farnsworth
The creator, not a character = matt groening, groening
A place, not a character = springfield, kwik e mart, moes tavern, krusty burger, evergreen terrace`,
},
{ id: 'mario', q: 'Name a Super Mario character', strip: '', kind: false,
t: `Mario, Luigi, Princess Peach/peach, Bowser, Yoshi, Toad, Donkey Kong/dk
| Waluigi, Wario, Rosalina
| Daisy/princess daisy, Bowser Jr./bowser jr/bowser junior, Koopa Troopa/koopa, Goomba, Boo, Shy Guy, Lakitu, Kamek, Birdo, Toadette, Diddy Kong/diddy, Dry Bones, Piranha Plant, Bullet Bill, Chain Chomp, Hammer Bro/hammer brother, Blooper, Cheep Cheep, Thwomp, Whomp, Bob-omb/bob omb/bobomb, Wiggler, Pokey, Monty Mole, Spiny, Buzzy Beetle, Magikoopa, King Boo, Petey Piranha, Larry Koopa/larry, Lemmy Koopa/lemmy, Wendy O. Koopa/wendy, Iggy Koopa/iggy, Roy Koopa/roy, Morton Koopa/morton, Ludwig von Koopa/ludwig, Koopalings, Toadsworth, Pauline, Cappy, Luma, Lubba, Captain Toad, Professor E. Gadd/e gadd, Nabbit, Funky Kong, Cranky Kong, Dixie Kong, King K. Rool/k rool, Baby Mario, Baby Luigi, Baby Peach, Metal Mario, Dry Bowser, Pink Gold Peach, Tanooki Mario, Fire Mario, Cat Peach, Fawful, Cackletta, Count Bleck, Dimentio, Kammy Koopa, Geno, Mallow, Smithy, Tatanga, Wart, Foreman Spike, Spike
| Prince Peasley, Popple, Rookie, Bowletta, Dark Star, Tiara, Topper, Hariet, Rango, Spewart, Madame Broode, Mollusque-Lanceur, Captain Syrup, Pianta, Noki, Bianco, Il Piantissimo, Shadow Mario, Petey, Gooper Blooper, Megaleg, Bouldergeist, Kingfin, Bugaboom, Mummipokey, Draglet, Lord Crump, Grodus, Vivian, Goombella, Koops, Bobbery, Admiral Bobbery, Ms. Mowz, Flurrie, Kooper, Bombette, Parakarry, Bow, Watt, Sushie, Lakilester, Kammy, Huey, Olivia, Bobby
| Tostarena, Professor Frogfucius`,
w: `From another game, not Super Mario = sonic, link, zelda, pikachu, kirby, samus, ganon, ganondorf, master chief, crash bandicoot, spyro, pac man
A place or item, not a character = mushroom kingdom, super mushroom, fire flower, star, warp pipe, power star, 1 up, question block, rainbow road
The creator = shigeru miyamoto, miyamoto, nintendo`,
},
{ id: 'console', q: 'Name a video game console', strip: '', kind: false,
t: `PlayStation/ps1/psx/playstation 1, PlayStation 2/ps2, PlayStation 3/ps3, PlayStation 4/ps4, PlayStation 5/ps5, Xbox, Nintendo Switch/switch, Wii, Game Boy/gameboy, Nintendo Entertainment System/nes/nintendo
| Steam Deck, Atari 2600/atari, Virtual Boy, Nintendo Switch 2/switch 2
| Xbox 360, Xbox One, Xbox Series X/series x, Xbox Series S/series s, Wii U, GameCube/nintendo gamecube, Nintendo 64/n64, Super Nintendo/snes/super nes, Game Boy Color/gbc, Game Boy Advance/gba, Nintendo DS/ds, Nintendo 3DS/3ds, 2DS/nintendo 2ds, Switch Lite, Switch OLED, PSP/playstation portable, PS Vita/vita/playstation vita, Sega Genesis/genesis/mega drive/sega mega drive, Sega Dreamcast/dreamcast, Sega Saturn/saturn, Sega Master System/master system, Game Gear/sega game gear, Atari Jaguar, Atari Lynx, Neo Geo, TurboGrafx-16/turbografx/pc engine, 3DO, Ouya, Magnavox Odyssey/odyssey, ColecoVision, Intellivision, Game & Watch/game and watch, PlayStation Portal, PS One, Oculus Quest/meta quest/quest, ROG Ally
| Sega CD/mega cd, Sega 32X/32x, Nomad, Atari 5200, Atari 7800, Vectrex, Neo Geo Pocket, WonderSwan, N-Gage/ngage, Philips CD-i/cd i, Pippin, Nuon, Amiga CD32/cd32, FM Towns Marty, Pocketstation, Game.com, Fairchild Channel F/channel f, Bally Astrocade, Pong, Gizmondo, Playdate, Analogue Pocket, Evercade, Atari VCS, Intellivision Amico, Nintendo 64DD/64dd, Famicom, Super Famicom, PC Engine
| Tiger Electronics R-Zone/r zone, Casio Loopy, Sega Pico, Koei PC-FX/pc fx, Bandai Playdia, Tapwave Zodiac, Nintendo Pokemon Mini/pokemon mini
| Apple Bandai Pippin, Atari Flashback`,
w: `A computer or phone, not a console = pc, mac, iphone, ipad, android, gaming pc, laptop, commodore 64, amiga, zx spectrum
A game, not a console = minecraft, fortnite, mario, zelda, halo, call of duty, tetris
A company, not a console = sony, microsoft, sega, valve, nintendo company
A controller or accessory = joycon, joy con, dualshock, kinect, wii remote, eyetoy, power glove`,
},
{ id: 'app', q: 'Name a social media app', strip: 'app', kind: false,
t: `Instagram/insta/ig, TikTok/tik tok, Facebook/fb, Snapchat/snap, Twitter/x, YouTube, WhatsApp
| BeReal, Threads, Bluesky
| Reddit, Pinterest, LinkedIn, Tumblr, Discord, Telegram, WeChat, Twitch, Messenger/facebook messenger, Vine, Myspace, Signal, Line, Kakao Talk/kakaotalk, Weibo, Douyin, Quora, Clubhouse, Mastodon, Truth Social, Parler, Gab, VK/vkontakte, Nextdoor, Flickr, Vimeo, Viber, Skype, Lemon8, Xiaohongshu/rednote/little red book, Kick, Rumble, Bilibili, Strava, Goodreads, Letterboxd, Yik Yak, Periscope, Google+/google plus, Friendster, Bebo, Orkut, Hi5, Ask.fm/ask fm, Whisper, Kik, Houseparty, Musical.ly/musically, Dubsmash, Path, Ello, Peach, Poparazzi, Dispo, Lapse, Locket, Retro, Substack Notes, Medium, Steemit, Minds, MeWe, Gettr, Spill, Hive, Post, Cohost, Pillowfort, Tribel, Diaspora
| QQ, Qzone, Mixi, Odnoklassniki, Xing, Plurk, Cyworld, StudiVZ, Hyves, Nasza Klasa, Draugiem, Tuenti, Skyrock, Taringa, Sina Weibo, VSCO, iMessage
| LiveJournal/live journal, Xanga`,
w: `A website or service, not a social media app = google, amazon, netflix, spotify, wikipedia, gmail, uber, airbnb, ebay, chatgpt
A dating app, not social media = tinder, bumble, hinge, grindr
A company, not an app = meta, alphabet, bytedance, tencent`,
},
{ id: 'fastfood', q: 'Name a fast food chain', strip: 'restaurant, restaurants', kind: false,
t: `McDonald's/mcdonalds/mcdonald/maccas/mickey d's, Burger King/bk, Wendy's/wendys, KFC/kentucky fried chicken, Taco Bell, Subway, Chick-fil-A/chick fil a/chickfila, Domino's/dominos, Pizza Hut
| In-N-Out/in n out/in and out, Five Guys, Shake Shack, Popeyes, Chipotle, Starbucks
| Arby's/arbys, Sonic/sonic drive in, Jack in the Box, Carl's Jr./carls jr, Hardee's/hardees, Dairy Queen/dq, Whataburger, White Castle, Culver's/culvers, Panda Express, Papa John's/papa johns, Little Caesars, Jimmy John's/jimmy johns, Jersey Mike's/jersey mikes, Firehouse Subs, Wingstop, Raising Cane's/raising canes/canes, Zaxby's/zaxbys, Bojangles, Church's Chicken/churchs, Del Taco, El Pollo Loco, Qdoba, Moe's/moes southwest grill, Checkers, Rally's/rallys, Krystal, Steak 'n Shake/steak n shake, Freddy's, Smashburger, Panera/panera bread, Dunkin'/dunkin donuts/dunkin, Tim Hortons/tim hortons/timmies, Krispy Kreme, Pret/pret a manger, Greggs, Nando's/nandos, Wimpy, Jollibee, Mos Burger, Lotteria, Hungry Jack's/hungry jacks, Harvey's, A&W/a and w, Long John Silver's/long john silvers, Captain D's, Boston Market, Baskin-Robbins/baskin robbins, Cold Stone, Auntie Anne's/auntie annes, Cinnabon, Wienerschnitzel, Portillo's, Pollo Tropical, Pollo Campero, Quiznos, Blimpie, Potbelly, Sbarro, Papa Murphy's, Marco's Pizza, Jet's Pizza, Hungry Howie's, Chuck E. Cheese/chuck e cheese, Tropical Smoothie, Smoothie King, Jamba/jamba juice, Dutch Bros, Leon, Itsu, Wasabi, Max Burgers, Quick, Hesburger, Telepizza, Jumbo Burger
| Biscuitville, Cook Out/cookout, Runza, Zippy's, Taco Bueno, Taco John's, Taco Time, Taco Cabana, Del Frisco, Ivar's, Dick's Drive-In, Burgerville, Skyline Chili, Gold Star Chili, Lee's Famous Recipe, Hot n Now, Back Yard Burgers, Good Times, Cheddar's, Fatburger, Johnny Rockets, Wahoo's, Rubio's, Baja Fresh, Pinkberry, Golden Chick, Mrs. Fields, Nathan's Famous/nathans, Gray's Papaya, Chowking, Mang Inasal, Greenwich, Yoshinoya, Sukiya, Matsuya, CoCo Ichibanya, Freshness Burger, Pollo Granjero, Chicken Licken, Steers, Galito's, Debonairs, Hungry Lion, Red Rooster, Oporto, Mary Brown's, Mr. Sub, Mucho Burrito, New York Fries, Swiss Chalet, Chick'n'Bap
| Pal's Sudden Service/pals`,
w: `A sit-down restaurant, not fast food = olive garden, applebees, chilis, red lobster, outback, outback steakhouse, ihop, dennys, cheesecake factory, texas roadhouse, buffalo wild wings, hooters, cracker barrel, tgi fridays, red robin
A shop or supermarket, not fast food = walmart, target, costco, 7 eleven, trader joes, whole foods, tesco
A fictional chain = krusty krab, krusty burger, los pollos hermanos, big kahuna burger, good burger, mooby's, monster burger`,
},
{ id: 'cocktail', q: 'Name a cocktail', strip: 'cocktail', kind: false,
t: `Margarita, Mojito, Martini, Old Fashioned, Pina Colada/piña colada, Cosmopolitan/cosmo, Daiquiri, Manhattan
| Long Island Iced Tea/long island, Sex on the Beach, Bloody Mary, Espresso Martini, Aperol Spritz/spritz
| Negroni, Mai Tai, Whiskey Sour/whisky sour, Moscow Mule, Gin and Tonic/g and t/gin tonic, Tom Collins, Mint Julep, Caipirinha, Paloma, Tequila Sunrise, Blue Lagoon, Screwdriver, White Russian, Black Russian, Mimosa, Bellini, Sangria, Irish Coffee, Sidecar, Gimlet, Dark 'n' Stormy/dark and stormy, Cuba Libre/rum and coke, Hurricane, Zombie, Singapore Sling, Pornstar Martini, French 75, Kir Royale, Sazerac, Boulevardier, Amaretto Sour, Pisco Sour, Rob Roy, Rusty Nail, Godfather, Grasshopper, Brandy Alexander, Mudslide, Lemon Drop, Appletini, Dirty Martini, Vesper, Gibson, Fuzzy Navel, Harvey Wallbanger, Tequila Slammer, Salty Dog, Greyhound, Sea Breeze, Cape Codder, Woo Woo, Hugo Spritz, Americano, Michelada, Pimm's Cup/pimms, Painkiller, Bramble, Aviation, Last Word, Corpse Reviver, Clover Club, Ramos Gin Fizz, Gin Fizz, Sloe Gin Fizz, Hemingway Daiquiri, Paper Plane, Penicillin, Jungle Bird, Cosmo, Tom and Jerry, Eggnog, Hot Toddy, Mulled Wine, Planter's Punch, Rum Punch, Bahama Mama, Blue Hawaiian, Kamikaze, B-52/b52, Baby Guinness, Jägerbomb/jagerbomb, Lychee Martini, Vieux Carre, Bee's Knees, Southside, Jack Rose, Stinger, Brooklyn, Martinez, Bijou, Hanky Panky, Bobby Burns, Blood and Sand, Toronto, El Diablo, Bloody Maria, Caesar, Red Snapper, Gin Rickey, Charlie Chaplin
| Ward Eight, Mary Pickford, El Presidente, Hotel Nacional, Doctor Funk, Fog Cutter, Scorpion Bowl, Three Dots and a Dash, Navy Grog, Saturn, Trinidad Sour, Death in the Afternoon, Earthquake, Chrysanthemum, Bamboo, Adonis, Tuxedo, Alaska, Widow's Kiss, Monkey Gland, Twentieth Century, Algonquin, Remember the Maine, Seelbach, Japanese Cocktail, Brandy Crusta, Morning Glory Fizz, Pegu Club, Naked and Famous, Oaxaca Old Fashioned, Gold Rush, Old Cuban, Trident, Industry Sour, Division Bell, Final Ward, Greenpoint, Red Hook, Cameron's Kick
| Kalimotxo, Suffering Bastard
| Missionary's Downfall`,
w: `A spirit, not a cocktail = vodka, gin, rum, tequila, whiskey, whisky, bourbon, scotch, brandy, cognac, mezcal, absinthe, sake, soju
A beer or wine, not a cocktail = beer, lager, ipa, wine, champagne, prosecco, cider
A soft drink, not a cocktail = coke, lemonade, sprite, shirley temple, roy rogers, arnold palmer`,
},
];
