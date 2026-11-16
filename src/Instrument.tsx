import { useSelector } from '@legendapp/state/react'
import { Canvas, extend, useFrame, useThree } from '@react-three/fiber'
import { Component, useEffect, useRef, useState, type ReactNode } from 'react'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { ACESFilmicToneMapping, Group, PMREMGenerator } from 'three/webgpu'

import { PIPES } from './game.ts'
import { game$ } from './state.ts'

const RoundedBox = extend(RoundedBoxGeometry)
const pipeX = (index: number) => (index - 2.5) * 0.88

const Lighting = () => {
    const { renderer, scene, invalidate, camera, size } = useThree()
    useEffect(() => {
        const room = new RoomEnvironment()
        const generator = new PMREMGenerator(renderer)
        const target = generator.fromScene(room, 0.04)
        scene.environment = target.texture
        scene.environmentIntensity = 0.65
        invalidate()
        return () => {
            scene.environment = null
            target.dispose()
            generator.dispose()
            room.dispose()
        }
    }, [renderer, scene, invalidate])
    useEffect(() => {
        camera.zoom = Math.min(size.width / 8.6, size.height / (size.width <= 700 ? 6.4 : 9.2))
        camera.updateProjectionMatrix()
        invalidate()
    }, [camera, size, invalidate])
    return (
        <>
            <ambientLight intensity={0.8} />
            <directionalLight position={[-3, 7, 5]} intensity={3.5} castShadow shadow-mapSize={[1024, 1024]} shadow-bias={-0.001} />
            <directionalLight position={[5, 2, -2]} color="#daefbd" intensity={2} />
        </>
    )
}

const Pipe = ({ index }: { index: number }) => {
    const selected = useSelector(() => game$.selected.get() === index)
    const charge = useSelector(() => (game$.charging.get() && game$.selected.get() === index ? game$.charge.get() : 0))
    const amplitude = useSelector(() =>
        game$.tones
            .get()
            .filter((tone) => tone.pipe === index)
            .reduce((sum, tone) => sum + tone.amplitude, 0)
    )
    const length = 3.6 - index * 0.32
    return (
        <group
            position={[pipeX(index), 1 - length / 2, 0]}
            onPointerDown={(event) => {
                event.stopPropagation()
                if (!game$.charging.peek() && game$.status.peek() === 'playing') game$.selected.set(index)
            }}
        >
            <mesh castShadow receiveShadow>
                <RoundedBox args={[0.73, length, 0.82, 3, 0.13]} />
                <meshPhysicalNodeMaterial
                    color={selected ? '#fafbf0' : '#e6e9e1'}
                    metalness={0.18}
                    roughness={0.27}
                    clearcoat={0.65}
                />
            </mesh>
            <mesh position={[0, length / 2 - 0.03, 0]}>
                <cylinderGeometry args={[0.29, 0.29, 0.13, 40]} />
                <meshStandardNodeMaterial color="#84938a" metalness={0.85} roughness={0.25} />
            </mesh>
            <mesh position={[0, length / 2 + 0.038, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                <circleGeometry args={[0.215, 40]} />
                <meshStandardNodeMaterial color="#26372e" roughness={0.65} />
            </mesh>
            <mesh position={[0, length / 2 + 0.045, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                <torusGeometry args={[0.245, 0.035, 12, 40]} />
                <meshStandardNodeMaterial color={selected ? '#d9f286' : '#cad1c1'} metalness={0.6} roughness={0.25} />
            </mesh>
            <mesh position={[0, -0.2, 0.415]}>
                <RoundedBox args={[0.12, length - 0.95, 0.025, 2, 0.01]} />
                <meshStandardNodeMaterial color="#c6ccc2" metalness={0.3} roughness={0.45} />
            </mesh>
            <mesh position={[0, -(length - 0.95) / 2 - 0.2 + ((length - 0.95) * Math.max(0.015, charge, amplitude)) / 2, 0.433]}>
                <boxGeometry args={[0.085, (length - 0.95) * Math.min(1, Math.max(0.015, charge, amplitude)), 0.018]} />
                <meshStandardNodeMaterial
                    color={charge ? '#c5eb6a' : '#8ba384'}
                    emissive="#9ebd53"
                    emissiveIntensity={charge ? 0.7 : 0.12}
                />
            </mesh>
            {[0, 1, 2].map((line) => (
                <mesh key={line} position={[0.22, -length / 2 + 0.24 + line * 0.075, 0.4]}>
                    <boxGeometry args={[0.12, 0.014, 0.025]} />
                    <meshStandardNodeMaterial color="#85958a" />
                </mesh>
            ))}
        </group>
    )
}

const Mouth = () => {
    const ref = useRef<Group>(null)
    const selected = useSelector(game$.selected)
    const charging = useSelector(game$.charging)
    const invalidate = useThree((state) => state.invalidate)
    useEffect(() => invalidate(), [selected, charging, invalidate])
    useFrame((_, delta) => {
        if (!ref.current) return
        const targetX = pipeX(selected)
        const targetY = charging ? 1.42 : 1.85
        const factor = 1 - Math.exp(-14 * Math.min(delta, 0.05))
        ref.current.position.x += (targetX - ref.current.position.x) * factor
        ref.current.position.y += (targetY - ref.current.position.y) * factor
        if (Math.abs(targetX - ref.current.position.x) + Math.abs(targetY - ref.current.position.y) > 0.002) invalidate()
    })
    return (
        <group ref={ref} position={[pipeX(0), 1.85, 0]}>
            <mesh castShadow>
                <RoundedBox args={[0.76, 0.28, 0.9, 3, 0.12]} />
                <meshPhysicalNodeMaterial color="#35483f" metalness={0.65} roughness={0.26} clearcoat={0.6} />
            </mesh>
            <mesh position={[0, -0.15, 0]}>
                <cylinderGeometry args={[0.24, 0.2, 0.12, 32]} />
                <meshStandardNodeMaterial
                    color="#b9d56a"
                    emissive="#bbdc67"
                    emissiveIntensity={charging ? 0.8 : 0.15}
                    metalness={0.5}
                    roughness={0.25}
                />
            </mesh>
            <mesh position={[0, 0.145, 0]}>
                <RoundedBox args={[0.32, 0.018, 0.36, 2, 0.008]} />
                <meshStandardNodeMaterial color="#d9f08c" emissive="#d9f08c" emissiveIntensity={charging ? 0.9 : 0.2} />
            </mesh>
        </group>
    )
}

const Panflute = () => {
    return (
        <group rotation={[0, -0.08, -0.055]} position={[0, 0.2, 0]}>
            <Mouth />
            {PIPES.map((pipe, index) => (
                <Pipe key={pipe.name} index={index} />
            ))}
            <mesh position={[0, 0.26, -0.06]} castShadow receiveShadow>
                <RoundedBox args={[5.75, 0.28, 1.08, 3, 0.06]} />
                <meshPhysicalNodeMaterial color="#f4f5ed" metalness={0.35} roughness={0.25} clearcoat={0.5} />
            </mesh>
            <mesh position={[0, 0.26, 0.491]}>
                <boxGeometry args={[4.75, 0.018, 0.01]} />
                <meshStandardNodeMaterial color="#b5bfb0" metalness={0.6} roughness={0.3} />
            </mesh>
            {[-2.68, 2.68].map((x) => (
                <mesh key={x} position={[x, 0.26, 0.49]} rotation={[Math.PI / 2, 0, 0]}>
                    <cylinderGeometry args={[0.055, 0.055, 0.04, 16]} />
                    <meshStandardNodeMaterial color="#627368" metalness={0.85} roughness={0.28} />
                </mesh>
            ))}
        </group>
    )
}

const Platform = () => (
    <group position={[0, -2.85, -0.25]}>
        <mesh receiveShadow castShadow>
            <RoundedBox args={[7.1, 0.22, 3.3, 3, 0.1]} />
            <meshPhysicalNodeMaterial color="#eef0e8" roughness={0.3} metalness={0.25} clearcoat={0.5} />
        </mesh>
        <mesh position={[0, -0.14, 0]}>
            <RoundedBox args={[6.8, 0.14, 3.05, 3, 0.06]} />
            <meshStandardNodeMaterial color="#657665" metalness={0.65} roughness={0.4} />
        </mesh>
        <mesh position={[0, 0.12, 0.2]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[1.12, 1.15, 64]} />
            <meshStandardNodeMaterial color="#a6bb77" emissive="#b3cc85" emissiveIntensity={0.35} />
        </mesh>
        {[-1, 1].map((side) => (
            <group key={side} position={[side * 3.04, 0.12, 0]}>
                {[-0.6, -0.3, 0, 0.3, 0.6].map((z) => (
                    <mesh key={z} position={[0, 0, z]}>
                        <boxGeometry args={[0.34, 0.02, 0.065]} />
                        <meshStandardNodeMaterial color="#859478" metalness={0.6} roughness={0.4} />
                    </mesh>
                ))}
            </group>
        ))}
        <mesh position={[0, -0.25, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
            <planeGeometry args={[200, 200]} />
            <shadowMaterial transparent opacity={0.16} />
        </mesh>
    </group>
)

class SceneBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
    state = { failed: false }
    static getDerivedStateFromError() {
        return { failed: true }
    }
    componentDidCatch(error: Error) {
        console.error('Instrument renderer:', error)
    }
    render() {
        return this.state.failed ? (
            <div className="scene-error" role="alert">
                <strong>The 3D instrument could not start.</strong>
                <span>Enable hardware acceleration and reload. The waveform and controls below still work.</span>
            </div>
        ) : (
            this.props.children
        )
    }
}

export default function Instrument() {
    const [backend, setBackend] = useState('INITIALIZING')
    return (
        <>
            <SceneBoundary>
                <Canvas
                    orthographic
                    frameloop="demand"
                    dpr={[1, 1.75]}
                    camera={{ position: [3.5, 4.8, 11], near: 0.1, far: 100 }}
                    renderer={{ antialias: true, alpha: true, shadows: true, toneMapping: ACESFilmicToneMapping }}
                    onCreated={({ renderer }) => setBackend('isWebGPUBackend' in renderer.backend ? 'WEBGPU' : 'WEBGL2 FALLBACK')}
                    fallback={
                        <div className="scene-error">3D rendering is unavailable in this browser. Use the controls below to play.</div>
                    }
                >
                    <Lighting />
                    <Panflute />
                    <Platform />
                </Canvas>
            </SceneBoundary>
            <div className="renderer-label">
                <span className="tiny-dot" />
                {backend}
            </div>
        </>
    )
}
