import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { 
    ChevronRight, 
    MessageCircle, 
    Instagram, 
    Facebook, 
    MapPin, 
    Phone, 
    Mail, 
    CheckCircle2,
    ArrowRight,
    Menu,
    X,
    Star,
    Lock
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { MagicButton } from "@/components/ui/magic-button";
import { cn } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import { toast } from "sonner";
import { useCompanySettings } from "@/hooks/useCompanySettings";


const LandingPage = () => {
    const navigate = useNavigate();
    const { settings } = useCompanySettings();
    const [isMenuOpen, setIsMenuOpen] = useState(false);

    const [scrolled, setScrolled] = useState(false);
    const [selectedProject, setSelectedProject] = useState<{ title: string; category: string; img: string } | null>(null);
    const [formData, setFormData] = useState({
        name: '',
        email: '',
        phone: '',
        message: ''
    });
    const [submitting, setSubmitting] = useState(false);

    useEffect(() => {
        const handleScroll = () => {
            setScrolled(window.scrollY > 50);
        };
        window.addEventListener("scroll", handleScroll);
        return () => window.removeEventListener("scroll", handleScroll);
    }, []);

    const handleFormSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setSubmitting(true);
        try {
            // Insert into 'sales' table as a new lead in the initial funnel stage ('prospecto')
            const { error } = await supabase
                .from('sales')
                .insert([{
                    client_name: formData.name,
                    client_phone: formData.phone,
                    client_email: formData.email,
                    product: formData.message ? `Site: ${formData.message.slice(0, 60)}` : 'Interesse via Site',
                    quantity: 1,
                    unit_price: 0,
                    total_value: 0,
                    status: 'prospecto',
                    channel: 'cliente',
                    contact_date: new Date().toISOString().split('T')[0],
                    temperature: 'quente',
                    notes: formData.message ? `Mensagem enviada pelo site: ${formData.message}` : 'Solicitação de consultoria enviada pela Landing Page.'
                }]);

            if (error) throw error;
            
            toast.success("Solicitação enviada com sucesso! Entraremos em contato em breve.");
            setFormData({ name: '', email: '', phone: '', message: '' });
        } catch (error: any) {
            console.error('Error submitting lead:', error);
            toast.error("Erro ao enviar solicitação. Tente novamente ou use o WhatsApp.");
        } finally {
            setSubmitting(false);
        }
    };

    const companyPhone = (settings?.phone && settings.phone !== "(11) 9999-9999") ? settings.phone : "(22) 99703-9852";
    const companyWhatsappDigits = companyPhone.replace(/\D/g, '') || "22997039852";
    const whatsappUrl = `https://wa.me/55${companyWhatsappDigits}?text=${encodeURIComponent("Olá! Vim pelo site da BJL Planejados e gostaria de solicitar um orçamento.")}`;
    const companyAddress = (settings?.address && settings.address !== "Av. Luxury, 1000 - SP") ? settings.address : "Rua Maria Vitipo Raposo, 138";
    const companyInstagram = (settings?.instagram || "@bjlmoveisplanejados").replace('@', '');

    return (
        <div className="min-h-screen bg-[#050505] text-white selection:bg-primary selection:text-black overflow-x-hidden font-sans">
            {/* Header */}
            <header className={cn(
                "fixed top-0 left-0 right-0 z-50 transition-all duration-500 px-6 lg:px-20 py-4 flex items-center justify-between",
                scrolled ? "bg-black/80 backdrop-blur-xl border-b border-white/5 py-4" : "bg-transparent py-8"
            )}>
                <div className="flex items-center gap-3">
                    <img src="/logo-bjl.png" alt="BJL Logo" className="h-10 w-10 object-contain rounded-full border border-primary/30" />
                    <span className="text-xl font-black tracking-tighter uppercase shimmer-gold">{settings?.name || "BJL Planejados"}</span>
                </div>


                <nav className="hidden lg:flex items-center gap-10">
                    {["Início", "Sobre", "Projetos", "Contato"].map((item) => (
                        <a key={item} href={`#${item.toLowerCase()}`} className="text-[10px] font-black uppercase tracking-[0.2em] text-white/60 hover:text-primary transition-colors">
                            {item}
                        </a>
                    ))}
                    <div className="flex items-center gap-4">
                        <Button 
                            variant="ghost" 
                            className="text-[10px] font-black uppercase tracking-widest text-white/40 hover:text-primary transition-colors flex items-center gap-2"
                            onClick={() => navigate('/login')}
                        >
                            <Lock className="h-3 w-3" />
                            Área do Colaborador
                        </Button>
                        <Button 
                            variant="outline" 
                            onClick={() => navigate('/portal-cliente')}
                            className="rounded-full border-primary/30 text-primary hover:bg-primary/10 font-bold uppercase text-[10px] tracking-widest px-8"
                        >
                            Portal do Cliente
                        </Button>
                    </div>
                </nav>

                <button className="lg:hidden text-white" onClick={() => setIsMenuOpen(!isMenuOpen)}>
                    {isMenuOpen ? <X /> : <Menu />}
                </button>
            </header>

            {/* Mobile Menu */}
            {isMenuOpen && (
                <div className="fixed inset-0 z-40 bg-black flex flex-col items-center justify-center gap-8 animate-in fade-in duration-300">
                    {["Início", "Sobre", "Projetos", "Contato"].map((item) => (
                        <a 
                            key={item} 
                            href={`#${item.toLowerCase()}`} 
                            className="text-2xl font-black uppercase tracking-widest text-white hover:text-primary"
                            onClick={() => setIsMenuOpen(false)}
                        >
                            {item}
                        </a>
                    ))}
                    <div className="h-px w-20 bg-white/10 my-4" />
                    <Button 
                        variant="outline" 
                        onClick={() => {
                            setIsMenuOpen(false);
                            navigate('/portal-cliente');
                        }}
                        className="rounded-full border-primary/30 text-primary hover:bg-primary/10 font-bold uppercase text-xs tracking-widest px-8"
                    >
                        Portal do Cliente
                    </Button>
                    <button 
                        className="text-sm font-black uppercase tracking-widest text-white/50 hover:text-primary flex items-center gap-3"
                        onClick={() => navigate('/login')}
                    >
                        <Lock className="h-4 w-4" />
                        Área do Colaborador
                    </button>
                </div>
            )}

            {/* Hero Section */}
            <section id="início" className="relative h-screen flex items-center justify-center px-6 overflow-hidden">
                <div className="absolute inset-0 bg-[url('/projetos/20261008_191139533_iOS.jpg')] bg-cover bg-center">
                    <div className="absolute inset-0 bg-black/70 backdrop-blur-[2px]" />
                    <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-black/30 to-[#050505]" />
                </div>

                <div className="relative z-10 text-center max-w-4xl space-y-8 animate-in slide-in-from-bottom duration-1000">
                    <div className="flex justify-center">
                        <div className="px-4 py-1.5 rounded-full bg-primary/10 border border-primary/20 backdrop-blur-md mb-4">
                            <span className="text-[10px] font-black uppercase tracking-[0.3em] text-primary">Móveis Planejados Sob Medida</span>
                        </div>
                    </div>
                    <h1 className="text-5xl lg:text-8xl font-black tracking-tighter leading-[0.9] lg:leading-[0.8]">
                        Transformando <br />
                        <span className="shimmer-gold">Ambientes</span> em <br />
                        Obras de Arte
                    </h1>
                    <p className="text-lg lg:text-xl text-white/60 font-medium max-w-2xl mx-auto leading-relaxed">
                        Realize o sonho de mobiliar seu espaço com qualidade, prazo e garantia.
                    </p>
                    <div className="flex flex-col sm:flex-row items-center justify-center gap-6 pt-4">
                        <a href={whatsappUrl} target="_blank" rel="noopener noreferrer">
                            <MagicButton className="h-16 px-12 text-sm uppercase font-black tracking-widest shadow-2xl shadow-primary/20">
                                Solicitar Orçamento Gratuito
                            </MagicButton>
                        </a>
                        <a href="#projetos" className="flex items-center gap-3 text-[10px] font-black uppercase tracking-[0.2em] text-white hover:text-primary transition-all group">
                            Ver Galeria de Projetos <ChevronRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
                        </a>
                    </div>
                </div>

                {/* Mouse Scroll indicator */}
                <div className="absolute bottom-10 left-1/2 -translate-x-1/2 animate-bounce opacity-30">
                    <div className="w-1 h-12 rounded-full bg-gradient-to-b from-primary to-transparent" />
                </div>
            </section>

            {/* Stats Section */}
            <section className="py-20 px-6 lg:px-20 relative border-y border-white/5 bg-white/[0.01]">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-12 lg:gap-20 max-w-3xl mx-auto">
                    {[
                        { label: "Projetos Entregues", value: "+200" },
                        { label: "Entregando Sonhos", value: "+ de 7 anos" },
                    ].map((stat, idx) => (
                        <div key={idx} className="flex flex-col items-center text-center space-y-2">
                            <span className="text-4xl lg:text-5xl font-black tracking-tighter text-luxury">{stat.value}</span>
                            <span className="text-[10px] font-black uppercase tracking-widest text-white/40">{stat.label}</span>
                        </div>
                    ))}
                </div>
            </section>

            {/* About Section */}
            <section id="sobre" className="py-32 px-6 lg:px-20 bg-white/[0.01] border-b border-white/5">
                <div className="max-w-6xl mx-auto space-y-16">
                    <div className="text-center max-w-3xl mx-auto space-y-4">
                        <span className="text-[10px] font-black uppercase tracking-[0.4em] text-primary">Sobre a BJL Planejados</span>
                        <h2 className="text-4xl lg:text-6xl font-black tracking-tighter">
                            Excelência em cada <span className="shimmer-gold">detalhe</span>
                        </h2>
                        <p className="text-white/60 text-base lg:text-lg font-medium leading-relaxed">
                            Há mais de 7 anos transformando projetos em realidade, unindo fabricação própria sob medida, materiais de primeira linha e compromisso rigoroso com cada entrega.
                        </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                        {[
                            {
                                title: "100% MDF de Alto Padrão",
                                desc: "Trabalhamos com chapas selecionadas e acabamentos resistentes para máxima durabilidade em todos os ambientes."
                            },
                            {
                                title: "Ferragens com Amortecedor",
                                desc: "Corrediças telescópicas e dobradiças com fechamento suave (Soft Close) para conforto no dia a dia."
                            },
                            {
                                title: "Fabricação & Montagem Própria",
                                desc: "Acompanhamento direto da nossa marcenaria até a instalação final na sua casa ou empresa."
                            },
                            {
                                title: "Qualidade, Prazo e Garantia",
                                desc: "Mais de 200 projetos entregues com transparência, respeito ao cronograma e garantia contratual."
                            }
                        ].map((item, idx) => (
                            <div key={idx} className="p-8 rounded-[2rem] bg-white/5 border border-white/10 space-y-4 hover:border-primary/40 transition-all">
                                <div className="h-10 w-10 rounded-xl bg-primary/15 border border-primary/30 flex items-center justify-center text-primary">
                                    <CheckCircle2 className="h-5 w-5" />
                                </div>
                                <h3 className="text-lg font-black tracking-tight">{item.title}</h3>
                                <p className="text-sm text-white/50 font-medium leading-relaxed">{item.desc}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* Featured Projects */}
            <section id="projetos" className="py-32 px-6 lg:px-20 space-y-20">
                <div className="flex flex-col lg:flex-row justify-between items-end gap-8">
                    <div className="space-y-4">
                        <span className="text-[10px] font-black uppercase tracking-[0.4em] text-primary">Nosso Portfólio</span>
                        <h2 className="text-4xl lg:text-6xl font-black tracking-tighter">Projetos que Inspiram</h2>
                    </div>
                    <p className="text-white/40 text-sm max-w-sm font-medium leading-relaxed">
                        Cada projeto é único, desenhado para refletir a personalidade e o estilo de vida de nossos clientes mais exigentes.
                    </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                    {[
                        { title: "Cozinha Planejada com Bancada & LED", category: "Cozinha & Gourmet", img: "/projetos/20260809_133536869_iOS.jpg" },
                        { title: "Painel Ripado com Porta Mimetizada & LED", category: "Sala de Estar", img: "/projetos/20261008_191139533_iOS.jpg" },
                        { title: "Sala de Jantar com Cristaleira Iluminada", category: "Sala de Jantar", img: "/projetos/20261101_135214000_iOS.jpg" },
                        { title: "Home TV Amadeirado com Porta Integrada", category: "Living & TV", img: "/projetos/20260821_211056411_iOS.jpg" },
                        { title: "Painel TV Marmorizado & Rack Suspenso", category: "Home Theater", img: "/projetos/20261101_135404000_iOS.jpg" },
                        { title: "Painel Retroiluminado & Rack Ripado", category: "Sala & Dormitório", img: "/projetos/20260824_135939593_iOS.jpg" },
                        { title: "Gabinete Sob Medida & Armário Espelhado", category: "Banheiro & Lavabo", img: "/projetos/20251105_191714672_iOS.jpg" },
                    ].map((project, idx) => (
                        <div 
                            key={idx} 
                            onClick={() => setSelectedProject(project)}
                            className="group relative aspect-[4/5] rounded-[2.5rem] overflow-hidden luxury-shadow border border-white/5 cursor-pointer"
                        >
                            <img src={project.img} alt={project.title} loading="lazy" className="absolute inset-0 h-full w-full object-cover transition-transform duration-1000 group-hover:scale-110" />
                            <div className="absolute inset-0 bg-gradient-to-t from-black via-black/20 to-transparent opacity-60 group-hover:opacity-90 transition-opacity" />
                            <div className="absolute bottom-8 left-8 right-8 flex flex-col gap-2 translate-y-4 group-hover:translate-y-0 transition-transform duration-500">
                                <span className="text-[10px] font-black uppercase tracking-widest text-primary">{project.category}</span>
                                <h3 className="text-2xl font-black tracking-tight">{project.title}</h3>
                                <button className="flex items-center gap-2 text-[9px] font-black uppercase tracking-widest text-white/60 group-hover:text-white transition-colors mt-4">
                                    Ampliar Projeto <ArrowRight className="h-3 w-3" />
                                </button>
                            </div>
                        </div>
                    ))}
                </div>

                {/* Lightbox Modal para ampliar foto do projeto */}
                {selectedProject && (
                    <div 
                        className="fixed inset-0 z-[100] bg-black/90 backdrop-blur-xl flex items-center justify-center p-4 sm:p-8 animate-in fade-in duration-200"
                        onClick={() => setSelectedProject(null)}
                    >
                        <div 
                            className="relative max-w-4xl w-full bg-[#0a0a0c] border border-white/10 rounded-[2rem] overflow-hidden shadow-2xl flex flex-col max-h-[90vh]"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <button 
                                onClick={() => setSelectedProject(null)}
                                className="absolute top-4 right-4 z-10 h-10 w-10 rounded-full bg-black/70 border border-white/10 flex items-center justify-center text-white hover:text-primary transition-colors"
                            >
                                <X className="h-5 w-5" />
                            </button>
                            <div className="flex-1 overflow-hidden bg-black flex items-center justify-center max-h-[70vh]">
                                <img 
                                    src={selectedProject.img} 
                                    alt={selectedProject.title} 
                                    className="max-h-[70vh] w-auto object-contain"
                                />
                            </div>
                            <div className="p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-t border-white/10">
                                <div>
                                    <span className="text-[10px] font-black uppercase tracking-widest text-primary">{selectedProject.category}</span>
                                    <h3 className="text-xl sm:text-2xl font-black tracking-tight text-white">{selectedProject.title}</h3>
                                </div>
                                <a 
                                    href={`https://wa.me/55${companyWhatsappDigits}?text=${encodeURIComponent(`Olá! Vi o projeto "${selectedProject.title}" no site da BJL Planejados e gostaria de solicitar um orçamento.`)}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                >
                                    <MagicButton className="h-12 px-8 text-xs uppercase font-black tracking-widest">
                                        Orçar Projeto Parecido
                                    </MagicButton>
                                </a>
                            </div>
                        </div>
                    </div>
                )}
            </section>

            {/* Contact Section */}
            <section id="contato" className="py-32 px-6 lg:px-20 relative overflow-hidden">
                <div className="absolute -top-40 -right-40 w-96 h-96 bg-primary/20 rounded-full blur-[160px]" />
                <div className="absolute -bottom-40 -left-40 w-96 h-96 bg-primary/10 rounded-full blur-[160px]" />

                <div className="relative z-10 landing-glass-card rounded-[3rem] p-10 lg:p-20 grid grid-cols-1 lg:grid-cols-2 gap-20 luxury-shadow">
                    <div className="space-y-12">
                        <div className="space-y-4">
                            <h2 className="text-4xl lg:text-6xl font-black tracking-tighter">Vamos projetar seu <br /> <span className="shimmer-gold">próximo sonho?</span></h2>
                            <p className="text-white/60 font-medium leading-relaxed">Solicite uma consultoria gratuita com nossos especialistas em design de interiores.</p>
                        </div>

                        <div className="space-y-8">
                            <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-6 group">
                                <div className="h-14 w-14 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center group-hover:bg-primary group-hover:text-black transition-all duration-500">
                                    <Phone className="h-6 w-6" />
                                </div>
                                <div className="flex flex-col">
                                    <span className="text-[10px] font-black uppercase text-white/30 tracking-widest">Fale Conosco / WhatsApp</span>
                                    <span className="text-xl font-bold group-hover:text-primary transition-colors">{companyPhone}</span>
                                </div>
                            </a>
                            <div className="flex items-center gap-6 group">
                                <div className="h-14 w-14 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center group-hover:bg-primary group-hover:text-black transition-all duration-500">
                                    <MapPin className="h-6 w-6" />
                                </div>
                                <div className="flex flex-col">
                                    <span className="text-[10px] font-black uppercase text-white/30 tracking-widest">Nossa Sede</span>
                                    <span className="text-xl font-bold">{companyAddress}</span>
                                </div>
                            </div>
                            <a href={`https://instagram.com/${companyInstagram}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-6 group">
                                <div className="h-14 w-14 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center group-hover:bg-primary group-hover:text-black transition-all duration-500">
                                    <Instagram className="h-6 w-6" />
                                </div>
                                <div className="flex flex-col">
                                    <span className="text-[10px] font-black uppercase text-white/30 tracking-widest">Nosso Instagram</span>
                                    <span className="text-xl font-bold group-hover:text-primary transition-colors">@{companyInstagram}</span>
                                </div>
                            </a>
                        </div>

                        <div className="flex gap-4">
                            <a href={`https://instagram.com/${companyInstagram}`} target="_blank" rel="noopener noreferrer">
                                <Button variant="ghost" size="icon" className="h-12 w-12 rounded-xl bg-white/5 border border-white/10 hover:text-primary transition-all">
                                    <Instagram className="h-5 w-5" />
                                </Button>
                            </a>
                            {settings?.facebook && (
                                <a href={settings.facebook} target="_blank" rel="noopener noreferrer">
                                    <Button variant="ghost" size="icon" className="h-12 w-12 rounded-xl bg-white/5 border border-white/10 hover:text-primary transition-all">
                                        <Facebook className="h-5 w-5" />
                                    </Button>
                                </a>
                            )}
                            <a href={whatsappUrl} target="_blank" rel="noopener noreferrer">
                                <Button variant="ghost" size="icon" className="h-12 w-12 rounded-xl bg-white/5 border border-white/10 hover:text-primary transition-all">
                                    <MessageCircle className="h-5 w-5" />
                                </Button>
                            </a>
                        </div>

                    </div>

                    <form onSubmit={handleFormSubmit} className="bg-white/5 border border-white/10 p-10 rounded-[2.5rem] space-y-6 relative overflow-hidden backdrop-blur-xl">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                            <div className="space-y-2">
                                <label className="text-[10px] font-black uppercase tracking-widest text-white/40 ml-1">Nome Completo</label>
                                <input 
                                    required
                                    className="w-full bg-white/5 border border-white/10 rounded-2xl h-14 px-6 focus:border-primary outline-none transition-all font-bold text-sm" 
                                    placeholder="Seu nome"
                                    value={formData.name}
                                    onChange={(e) => setFormData({...formData, name: e.target.value})}
                                />
                            </div>
                            <div className="space-y-2">
                                <label className="text-[10px] font-black uppercase tracking-widest text-white/40 ml-1">WhatsApp</label>
                                <input 
                                    required
                                    className="w-full bg-white/5 border border-white/10 rounded-2xl h-14 px-6 focus:border-primary outline-none transition-all font-bold text-sm" 
                                    placeholder="(22) 99999-9999"
                                    value={formData.phone}
                                    onChange={(e) => setFormData({...formData, phone: e.target.value})}
                                />
                            </div>
                        </div>
                        <div className="space-y-2">
                            <label className="text-[10px] font-black uppercase tracking-widest text-white/40 ml-1">E-mail</label>
                            <input 
                                required
                                type="email"
                                className="w-full bg-white/5 border border-white/10 rounded-2xl h-14 px-6 focus:border-primary outline-none transition-all font-bold text-sm" 
                                placeholder="exemplo@email.com"
                                value={formData.email}
                                onChange={(e) => setFormData({...formData, email: e.target.value})}
                            />
                        </div>
                        <div className="space-y-2">
                            <label className="text-[10px] font-black uppercase tracking-widest text-white/40 ml-1">Seu Ambiente (Opcional)</label>
                            <textarea 
                                className="w-full bg-white/5 border border-white/10 rounded-2xl h-32 p-6 focus:border-primary outline-none transition-all font-bold text-sm resize-none" 
                                placeholder="Conte-nos brevemente sobre o seu sonho..."
                                value={formData.message}
                                onChange={(e) => setFormData({...formData, message: e.target.value})}
                            />
                        </div>
                        <MagicButton 
                            disabled={submitting}
                            className="w-full h-16 text-sm font-black uppercase tracking-widest shadow-xl shadow-primary/20"
                        >
                            {submitting ? "Enviando..." : "Solicitar Consultoria Exclusive"}
                        </MagicButton>
                    </form>
                </div>
            </section>

            {/* Footer */}
            <footer className="py-20 border-t border-white/5 px-6 lg:px-20 text-center space-y-12">
                <div className="flex flex-col items-center gap-4">
                    <div className="flex items-center gap-3">
                        <img src="/logo-bjl.png" alt="BJL Logo" className="h-8 w-8 object-contain rounded-full opacity-50 grayscale" />
                        <span className="text-sm font-black uppercase tracking-[0.5em] text-white/30">{settings?.name || "BJL Planejados"}</span>
                    </div>

                    <p className="text-[10px] font-bold text-white/20 uppercase tracking-widest max-w-sm mx-auto leading-relaxed">
                        © 2026 {settings?.name || "BJL Móveis Planejados"} Ltda. Todos os direitos reservados. <br />
                        Design & Tecnologia para Viver Melhor.
                    </p>

                </div>

                <div className="flex justify-center">
                    <button 
                        onClick={() => navigate('/login')}
                        className="text-[9px] font-black uppercase tracking-[0.3em] text-white/20 hover:text-primary transition-colors flex items-center gap-2 group"
                    >
                        <Lock className="h-3 w-3 opacity-50 group-hover:opacity-100" />
                        Acesso Restrito
                    </button>
                </div>
            </footer>

            {/* Floating WhatsApp */}
            <a 
                href={whatsappUrl} 
                target="_blank" 
                rel="noopener noreferrer"
                className="fixed bottom-10 right-10 z-50 h-16 w-16 bg-emerald-500 rounded-full flex items-center justify-center shadow-2xl shadow-emerald-500/40 hover:scale-110 transition-transform cursor-pointer"
            >
                <MessageCircle className="h-8 w-8 text-white" />
            </a>

        </div>
    );
};

const LandingPageExport = LandingPage;
export default LandingPageExport;
