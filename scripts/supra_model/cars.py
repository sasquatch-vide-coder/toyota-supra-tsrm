"""The cars this folder can build. Each one names its own modules, axles and paint.

hub is where a wheel's centre sits (x, y), tire its outer radius and bore the free
radius inside the rim for the brakes."""
import importlib

CARS = {
    "mk2": dict(
        surfaces="surfaces", exterior="exterior", interior="interior", wheel="wheel", garage="garage", decals="decals",
        axles=(-1.32, 1.295), hub=(0.735, 0.3128), tire=0.316, bore=0.163, paint=(0.83, 0.83, 0.80),
    ),
    "mk3": dict(
        surfaces="mk3_surfaces", exterior="mk3_exterior", interior="mk3_interior", wheel="mk3_wheel", garage="mk3_garage", decals="mk3_decals",
        axles=(-1.2975, 1.2975), hub=(0.735, 0.3157), tire=0.319, bore=0.182, paint=(0.42, 0.006, 0.010),
        tones=dict(leather=(0.115, 0.113, 0.112), insert=(0.135, 0.133, 0.132), carpet=(0.075, 0.074, 0.074), headliner=(0.36, 0.355, 0.345), pillar=(0.12, 0.118, 0.116)),
    ),
    "mk4": dict(
        surfaces="mk4_surfaces", exterior="mk4_exterior", interior="mk4_interior", wheel="mk4_wheel", garage="mk4_garage", decals="mk4_decals", extra=("mk4_body.json",),
        axles=(-1.275, 1.275), hub=(0.762, 0.3180), tire=0.3215, tread=0.122, bore=0.190, spokes=0.045, paint=(0.40, 0.405, 0.41),
        tones=dict(dash=(0.026, 0.026, 0.028), hard=(0.017, 0.017, 0.018), leather=(0.021, 0.021, 0.023), insert=(0.030, 0.030, 0.033), carpet=(0.030, 0.030, 0.033), headliner=(0.160, 0.160, 0.166),
                   pillar=(0.075, 0.075, 0.078), stitch=(0.034, 0.034, 0.036), needle=(0.90, 0.88, 0.84)),
    ),
}


class Car:
    tones = None  # interior colours that differ from materials.cabin
    extra = ()  # data files the shell is built from
    tread = 0.112  # half the width of a tire
    spokes = 0.036  # how far out from the hub fixed parts may reach behind them

    def __init__(self, name):
        self.name = name
        self.__dict__.update(CARS[name])
        self.corners = [(s, z) for z in self.axles for s in (-1, 1)]

    def module(self, part):
        return importlib.import_module(getattr(self, part))

    def sources(self):
        """Files the painted shell depends on; its cache is kept until one of them changes."""
        return sorted({"lib.py", "surfaces.py", "exterior.py", getattr(self, "surfaces") + ".py", getattr(self, "exterior") + ".py", *self.extra})
