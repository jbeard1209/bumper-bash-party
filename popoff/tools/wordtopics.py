# Builds popoff/src/wordtopics.js: the Wordplay topics (rhymes, spellings, word pieces).
# Run once when the topics change:  pip install wordfreq pronouncing english-words && python3 popoff/tools/wordtopics.py
# Answers are real English words people use (wordfreq), most common first: the order sets
# how rare an answer is, so obscure words earn the most bonus time.
import json, os, re
from wordfreq import top_n_list, zipf_frequency
import pronouncing
from english_words import get_english_words_set

# a dictionary check keeps out names and abbreviations (web2 + GCIDE, lowercase entries only)
DICT = get_english_words_set(['gcide', 'web2'], lower=False, alpha=True)
MODERN = set('cafe podcast email website online selfie emoji app apps blog internet laptop smartphone software hashtag wifi okay'.split())

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'src', 'wordtopics.js')
MAX_LEN = 520   # a pattern with more answers than this is too easy (and too big to ship)
MIN_ZIPF = 2.5  # how common a word must be to count at all
RHYME_ZIPF = 2.9  # rhymes come from a pronouncing dictionary full of names: only well-known words

# never offered as answers (and so never typed by a CPU)
BLOCK = set('''
fuck fucking fucked fucker fuckers motherfucker shit shitty bullshit bitch bitches bitchy cunt cunts dick dicks
cock cocks pussy pussies whore whores slut sluts bastard bastards asshole assholes nigger niggers nigga niggas
fag fags faggot faggots retard retarded retards dyke dykes tranny chink chinks spic spics kike kikes wetback
gook gooks coon coons twat twats wanker wankers piss pissed jizz cum cumming dildo dildos porn porno rape raped
rapist rapists molest boner boners tits titties nazi nazis hitler slave slaves anal anus penis vagina horny
semen sperm testicle testicles orgasm erection masturbate masturbation hooker hookers hoe hoes skank tit
damn goddamn hell crap prick pricks douche douchebag scrotum genital genitals blowjob handjob nude nudes
negro negroes paki pakis raghead towelhead redneck rednecks hick hicks bimbo
'''.split())

# real two-letter words (everything else that short is an abbreviation)
SHORT = set('be he we me she see go no so to do my by hi oh ok up us is it in on at an am as if of or ox ax pi'.split())
# names, abbreviations and odd spellings that the frequency list or the rhyme dictionary bring in
JUNK = set('''
jake blake singh xing shing hing ng ing jun hon munn thun brun bunn simeone homerun nfl del el personnel accel atwell rachelle
zell helle nelle mar pr hr ar par bahr saar tarr haar karr altair sayre bair frere cousteau thibault boudreau dau gau loe
doan mone moen doane bohn concepcion lyne trine stine freda sayed dred matt blatt batt spratt landsat mame damme hight hite brite
jacque naik shaikh hake de re tv abbe brae gerais badu lue pru ballou bellew quai fop agee gnp co vy kansai frei hossain tremaine
aquitaine mcshane rayne wain dwight wright enright ebright enwright dunite clevite clyte beit feit fite allright spay dray risque
sitar jar ok un ed pro hey jay kay ray mae wray rae fay gay shea mcrae dey bey ney cray grey abbey nay hay jose andre fey lea
lee bree dee kee tee bee mi vee gee ree pee zee nee fee lu sue lou drew hugh hughes jew jews hue ewe yew pew ew lew
jo joe moe flo bo mo poe roe defoe bordeaux rouge depot bow tow sow doe hoe hoes mow row toe
rhee chee tee pete shree ji hee sri thee whee yee anime aka ama che tae aba rea dae dak tay uva ley baa shi sie cree
ftp bibi ged shih cod mon kai bae tai psi lai sai tri chi pho cho coe mau doh tho fro quo eyre ere err dell mel pell ell bel
jed zed ted stead thine hain bain swain rhine seine cain tyrone sloan tue foo cpu goo baku babu pugh poo calais marcel patel
carr dar sar gar amar parr ame jing ching ting ming ling bing ding chun dun dunne mun nat kat lat tat
cartman carney carlin carrick cartwright barton garth spencer spence penang hearst dearborn goodyear thatcher mahatma
'''.split())
vocab = [w for w in top_n_list('en', 120000) if re.fullmatch(r'[a-z]+', w) and len(w) >= 2]
vocab = [w for w in vocab if zipf_frequency(w, 'en') >= MIN_ZIPF and w not in BLOCK]
VSET = set(vocab)
ORDER = {w: i for i, w in enumerate(vocab)}

def ranked(words):
    return sorted({w for w in words if w in VSET and w not in BLOCK and w not in JUNK and (len(w) > 2 or w in SHORT) and (w in DICT or w in MODERN)}, key=lambda w: ORDER[w])

def rhymes(word):
    out = set(pronouncing.rhymes(word)) | {word}
    return ranked(w for w in out if re.fullmatch(r'[a-z]+', w) and zipf_frequency(w, 'en') >= RHYME_ZIPF)

import sys
FULL = 'full' in sys.argv
TOPICS = []
def add(tid, name, emoji, words, hint, min_len=30):
    if len(words) < min_len or len(words) > MAX_LEN:
        print('skip', tid, len(words)); return
    TOPICS.append({'id': tid, 'name': name, 'emoji': emoji, 'hint': hint, 'list': '|'.join(w.capitalize() for w in words)})
    print(f'{tid:14} {len(words):4}  ' + (' '.join(words) if FULL else ' '.join(words[:14]) + ' ... ' + ' '.join(words[-6:])))

for w, em in [('night', '🌙'), ('day', '☀️'), ('cake', '🎂'), ('bear', '🐻'), ('blue', '💙'), ('tree', '🌳'), ('snow', '❄️'),
              ('ring', '💍'), ('bell', '🔔'), ('fun', '🎉'), ('red', '🔴'), ('game', '🎮'), ('star', '⭐'), ('cat', '🐱'),
              ('line', '📏'), ('stone', '🪨'), ('rain', '🌧️'), ('sky', '🌤️')]:
    add('rhyme-' + w, f'Words that rhyme with {w.upper()}', em, rhymes(w), 'it’s the sound that counts, not the spelling', 14)

def where(fn): return ranked(w for w in vocab if fn(w))
add('end-tion', 'Words ending in -TION', '🔚', where(lambda w: w.endswith('tion') and len(w) > 5), '')
add('end-ology', 'Words ending in -OLOGY', '🎓', where(lambda w: w.endswith('ology')), '', 25)
add('end-ful', 'Words ending in -FUL', '🫙', where(lambda w: w.endswith('ful') and len(w) > 4), '')
add('end-less', 'Words ending in -LESS', '🕳️', where(lambda w: w.endswith('less') and len(w) > 5), '')
add('end-ship', 'Words ending in -SHIP', '🚢', where(lambda w: w.endswith('ship') and len(w) > 5), '', 25)
add('end-ous', 'Words ending in -OUS', '🌀', where(lambda w: w.endswith('ous') and len(w) > 4), '')
add('dbl-oo', 'Words with a double O', '👀', where(lambda w: 'oo' in w and len(w) > 3), '')
add('dbl-ee', 'Words with a double E', '👁️', where(lambda w: 'ee' in w and len(w) > 3), '')
add('dbl-ll', 'Words with a double L', '🦙', where(lambda w: 'll' in w and len(w) > 3), '')
add('dbl-ss', 'Words with a double S', '🐍', where(lambda w: 'ss' in w and len(w) > 3), '')
add('has-q', 'Words with a Q in them', '👑', where(lambda w: 'q' in w and len(w) > 3), '')
add('has-z', 'Words with a Z in them', '⚡', where(lambda w: 'z' in w and len(w) > 3), '')
add('has-x', 'Words with an X in them', '❌', where(lambda w: 'x' in w and len(w) > 3), '')
add('has-j', 'Words with a J in them', '🃏', where(lambda w: 'j' in w and len(w) > 3), '')
add('has-v', 'Words with a V in them', '✌️', where(lambda w: 'v' in w and len(w) > 3), '')
for piece, em in [('ant', '🐜'), ('cat', '🐈'), ('ear', '👂'), ('pen', '🖊️'), ('car', '🚗'), ('man', '🧍'), ('one', '1️⃣'), ('art', '🖼️'), ('ice', '🧊'), ('age', '⏳'), ('pot', '🍲'), ('hat', '🎩')]:
    add('in-' + piece, f'Words with "{piece.upper()}" hidden inside', em,
        where(lambda w, p=piece: p in w and w != p and len(w) > len(p) + 1), 'anywhere in the word, not the word itself')
for pre, em in [('sun', '🌞'), ('fire', '🔥'), ('water', '💧'), ('foot', '🦶'), ('book', '📚'), ('head', '🗣️'), ('back', '🔙'), ('house', '🏠'), ('under', '⬇️'), ('over', '⬆️'), ('out', '🚪'), ('air', '✈️'), ('sea', '🌊'), ('hand', '✋'), ('door', '🚪'), ('home', '🏡'), ('play', '🎈'), ('rain', '☔')]:
    add('pre-' + pre, f'Words starting with {pre.upper()}', em,
        where(lambda w, p=pre: w.startswith(p) and len(w) >= len(p) + 3), 'one word, not two', 15)

js = ['// Generated by popoff/tools/wordtopics.py from wordfreq (CC BY-SA 4.0, see shared/WORDS_LICENSE.txt)',
      '// and the CMU pronouncing dictionary. Do not edit by hand: change the script and run it again.',
      'export const WORD_TOPICS = ' + json.dumps(TOPICS, ensure_ascii=False, indent=0) + ';', '']
open(OUT, 'w').write('\n'.join(js))
print(len(TOPICS), 'topics,', os.path.getsize(OUT) // 1024, 'KB')
