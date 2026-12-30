from lib import material


def exterior(paint=(0.83, 0.83, 0.80)):
    m = material
    m("paint", paint, 0.35, coat=1.0)
    m("flare", (0.018, 0.018, 0.020), 0.32)
    m("trim", (0.016, 0.016, 0.018), 0.38)
    m("gloss", (0.010, 0.010, 0.012), 0.12, coat=0.5)
    m("rubber", (0.014, 0.014, 0.014), 0.75)
    m("void", (0.004, 0.004, 0.004), 0.9)
    m("under", (0.030, 0.029, 0.028), 0.6, 0.3)
    m("chrome", (0.80, 0.80, 0.80), 0.10, 1.0)
    m("emblem", (0.90, 0.90, 0.89), 0.20, 0.4)
    m("mirror", (0.85, 0.87, 0.90), 0.01, 1.0)
    m("windshield", (0.75, 0.85, 0.80), 0.0, trans=1.0, alpha=0.14)
    m("glass", (0.20, 0.24, 0.25), 0.0, trans=1.0, alpha=0.42)
    m("heater", (0.10, 0.045, 0.02), 0.5)
    m("amber", (0.95, 0.26, 0.015), 0.10, trans=0.35)
    m("redlens", (0.55, 0.006, 0.008), 0.10, trans=0.25)
    m("redpanel", (0.42, 0.005, 0.007), 0.12, coat=0.6)
    m("clearlens", (0.88, 0.90, 0.90), 0.05, trans=0.8, alpha=0.35)
    m("cover", (0.90, 0.92, 0.92), 0.0, trans=1.0, alpha=0.10)
    m("housing", (0.115, 0.130, 0.145), 0.35)
    m("reflector", (0.75, 0.75, 0.74), 0.22, 0.9)
    m("amberback", (0.70, 0.25, 0.03), 0.35, 0.3)
    m("redback", (0.45, 0.01, 0.01), 0.35, 0.3)
    m("bulb", (0.9, 0.85, 0.75), 0.1)
    m("gold", (0.55, 0.40, 0.16), 0.30, 0.8)
    m("decal", (0.12, 0.12, 0.115), 0.45)
    m("decalfill", (0.72, 0.71, 0.66), 0.40)
    m("plate", (0.8, 0.8, 0.8), 0.4)
    m("badge", (0.45, 0.02, 0.02), 0.25)
    m("tire", (0.020, 0.020, 0.020), 0.72)
    m("tirewhite", (0.80, 0.80, 0.77), 0.6)
    m("tireyellow", (0.85, 0.52, 0.03), 0.6)
    m("machined", (0.72, 0.72, 0.71), 0.24, 1.0)
    m("alloy", (0.46, 0.46, 0.45), 0.42, 0.75)
    m("groove", (0.012, 0.012, 0.012), 0.4)
    m("steel", (0.30, 0.29, 0.28), 0.38, 0.9)


def cabin(atlas=None, tones=None):
    """Interior finishes. tones replaces the colour of a finish for one car."""
    m = lambda name, color, *a, **k: material(name, (tones or {}).get(name, color), *a, **k)
    m("dash", (0.034, 0.034, 0.037), 0.55)
    m("hard", (0.022, 0.022, 0.024), 0.42)
    m("insert", (0.105, 0.105, 0.115), 0.75)
    m("leather", (0.045, 0.046, 0.052), 0.42)
    m("rimleather", (0.022, 0.022, 0.025), 0.36)
    m("carpet", (0.060, 0.060, 0.068), 0.95)
    m("headliner", (0.40, 0.385, 0.35), 0.9)
    m("pillar", (0.030, 0.030, 0.032), 0.6)
    m("stitch", (0.16, 0.16, 0.165), 0.7)
    m("piping", (0.42, 0.42, 0.42), 0.6)
    m("belt", (0.026, 0.026, 0.028), 0.65)
    m("lens", (0.9, 0.9, 0.9), 0.02, trans=1.0, alpha=0.06)
    m("needle", (0.95, 0.42, 0.03), 0.4)
    m("rearview", (0.85, 0.87, 0.90), 0.01, 1.0)
    d = m("decal2", (0.5, 0.5, 0.5), 0.4)
    if atlas:
        import bpy

        nt = d.node_tree
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = bpy.data.images.load(atlas)
        nt.links.new(t.outputs[0], nt.nodes["Principled BSDF"].inputs["Base Color"])
