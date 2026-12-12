from campaigns.audio import Audio
from campaigns.composer import Composer
from campaigns.drawer import Drawer
from campaigns.gestures import Gestures
from campaigns.keyboard import Keyboard
from campaigns.network import Network
from campaigns.paced import Paced
from campaigns.reflow import Reflow
from campaigns.render import Render
from campaigns.scale import Scale
from campaigns.scroll import Scroll
from campaigns.standalone import Standalone

ALL = {c.name: c for c in (Composer(), Gestures(), Network(), Audio(), Paced(), Scale(), Render(), Scroll(), Drawer(), Keyboard(), Standalone(), Reflow())}
