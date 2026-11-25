import os

Import("env")

framework_dir = env.PioPlatform().get_package_dir("framework-arduinoespressif32")
if framework_dir:
    network_src = os.path.join(framework_dir, "libraries", "Network", "src")
    if os.path.isdir(network_src):
        env.Append(CPPPATH=[network_src])
